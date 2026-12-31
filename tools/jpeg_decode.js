'use strict';
// Minimal baseline JPEG (SOF0, 8-bit, Huffman, no restart interval) decoder
// used by the offline real-photo evaluation harness and the real-photo Node
// regression tests.  No external dependencies.  Supports 1 or 3 components
// (grayscale / YCbCr), arbitrary 4:4:4 / 4:2:2 / 4:2:0 sampling and a single
// interleaved scan - which covers the camera JPEGs in tests/samples/set1/ and tests/samples/set2/.
//
// Returns { rgba: Uint8ClampedArray, width, height }.
// Throws a descriptive Error for progressive (SOF2), restart intervals,
// arithmetic coding or non-interleaved multi-scan files.

function fail(msg) { throw new Error('JPEG: ' + msg); }

var ZIGZAG = new Int32Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5,
  12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
  58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63
]);

// Precomputed 1-D IDCT matrix: T[u][x] = C(u) * cos((2x+1)u*pi/16) / 2
var IDCT_T = [];
(function () {
  for (var u = 0; u < 8; u++) {
    var row = new Float64Array(8);
    var cu = u === 0 ? 1 / Math.SQRT2 : 1;
    for (var x = 0; x < 8; x++) {
      row[x] = cu * Math.cos(((2 * x + 1) * u * Math.PI) / 16) / 2;
    }
    IDCT_T.push(row);
  }
})();

function buildHuffman(counts, vals) {
  var mincode = new Int32Array(17);
  var maxcode = new Int32Array(17);
  var valptr = new Int32Array(17);
  var code = 0, k = 0;
  for (var len = 1; len <= 16; len++) {
    valptr[len] = k;
    mincode[len] = code;
    code += counts[len - 1];
    maxcode[len] = code - 1;
    if (counts[len - 1] === 0) maxcode[len] = -1;
    code <<= 1;
    k += counts[len - 1];
  }
  return { mincode: mincode, maxcode: maxcode, valptr: valptr, vals: vals };
}

function BitReader(buf, pos, end) {
  this.buf = buf;
  this.pos = pos;
  this.end = end;
  this.bitBuf = 0;
  this.bitCnt = 0;
}
BitReader.prototype._nextByte = function () {
  if (this.pos >= this.end) return 0;
  var b = this.buf[this.pos++];
  if (b === 0xFF) {
    var n = this.pos < this.end ? this.buf[this.pos] : 0;
    if (n === 0x00) { this.pos++; return 0xFF; }
    if (n >= 0xD0 && n <= 0xD7) fail('restart markers are not supported');
    // Marker (EOI / next segment); return zeros to avoid overrun.
    return 0;
  }
  return b;
};
BitReader.prototype.readBit = function () {
  if (this.bitCnt === 0) {
    this.bitBuf = this._nextByte();
    this.bitCnt = 8;
  }
  this.bitCnt--;
  return (this.bitBuf >> this.bitCnt) & 1;
};
BitReader.prototype.receive = function (n) {
  var v = 0;
  for (var i = 0; i < n; i++) v = (v << 1) | this.readBit();
  return v;
};

function decodeHuffman(br, table) {
  var code = 0;
  for (var len = 1; len <= 16; len++) {
    code = (code << 1) | br.readBit();
    if (table.maxcode[len] >= 0 && code <= table.maxcode[len]) {
      var idx = table.valptr[len] + code - table.mincode[len];
      if (idx >= 0 && idx < table.vals.length) return table.vals[idx];
      break;
    }
  }
  fail('invalid Huffman code');
}

function extend(v, t) {
  if (t === 0) return 0;
  var vt = 1 << (t - 1);
  return v < vt ? v - ((1 << t) - 1) : v;
}

function decodeBlock(br, comp, dcTable, acTable, qt, pred, blockOut, blockOffset) {
  var t = decodeHuffman(br, dcTable);
  var diff = extend(br.receive(t), t);
  pred.dc += diff;
  var coeffs = blockOut;
  var base = blockOffset;
  for (var i = 0; i < 64; i++) coeffs[base + i] = 0;
  coeffs[base] = pred.dc * qt[0];
  var k = 1;
  while (k < 64) {
    var rs = decodeHuffman(br, acTable);
    var r = rs >> 4;
    var s = rs & 15;
    if (s === 0) {
      if (r === 15) { k += 16; continue; }
      break; // EOB
    }
    k += r;
    if (k >= 64) break;
    var val = extend(br.receive(s), s);
    var nat = ZIGZAG[k];
    coeffs[base + nat] = val * qt[nat];
    k++;
  }
}

function idctBlock(coeffs, base, plane, pw, px0, py0) {
  var tmp = idctBlock._tmp || (idctBlock._tmp = new Float64Array(64));
  var v, u, x, y, s;
  // Pass 1: horizontal frequency u -> x, for each vertical frequency row v.
  for (v = 0; v < 8; v++) {
    var rowOff = base + v * 8;
    for (x = 0; x < 8; x++) {
      s = 0;
      for (u = 0; u < 8; u++) s += IDCT_T[u][x] * coeffs[rowOff + u];
      tmp[v * 8 + x] = s;
    }
  }
  // Pass 2: vertical frequency v -> y.
  for (y = 0; y < 8; y++) {
    var py = py0 + y;
    var outRow = py * pw + px0;
    for (x = 0; x < 8; x++) {
      s = 0;
      for (v = 0; v < 8; v++) s += IDCT_T[v][y] * tmp[v * 8 + x];
      var val = s + 128;
      if (val < 0) val = 0; else if (val > 255) val = 255;
      plane[outRow + x] = val;
    }
  }
}

function samplePlane(plane, pw, ph, sx, sy) {
  if (sx < 0) sx = 0; else if (sx > pw - 1) sx = pw - 1;
  if (sy < 0) sy = 0; else if (sy > ph - 1) sy = ph - 1;
  var x0 = Math.floor(sx), y0 = Math.floor(sy);
  var x1 = x0 + 1 < pw ? x0 + 1 : x0;
  var y1 = y0 + 1 < ph ? y0 + 1 : y0;
  var fx = sx - x0, fy = sy - y0;
  var a = plane[y0 * pw + x0], b = plane[y0 * pw + x1];
  var c = plane[y1 * pw + x0], d = plane[y1 * pw + x1];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function decodeJpeg(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) fail('bad signature');
  var pos = 2;
  var qtables = {};
  var huff = {};
  var frame = null;
  var restartInterval = 0;
  var scansDecoded = 0;

  function readSegment() {
    while (pos < buf.length) {
      if (buf[pos] !== 0xFF) { pos++; continue; }
      while (pos < buf.length && buf[pos] === 0xFF) pos++;
      if (pos >= buf.length) break;
      var m = buf[pos++];
      if (m === 0xD9) return { marker: m };
      if (m === 0xD8 || (m >= 0xD0 && m <= 0xD7) || m === 0x01) continue;
      if (pos + 2 > buf.length) fail('truncated segment');
      var len = (buf[pos] << 8) | buf[pos + 1];
      var dataStart = pos + 2;
      var segEnd = pos + len;
      if (segEnd > buf.length) fail('truncated segment length');
      pos = segEnd;
      return { marker: m, start: dataStart, end: segEnd };
    }
    return { marker: 0xD9 };
  }

  var seg;
  while ((seg = readSegment()).marker !== 0xD9) {
    var m = seg.marker;
    if (m === 0xDB) { // DQT
      var qp = seg.start;
      while (qp < seg.end) {
        var pqTq = buf[qp++];
        var prec = pqTq >> 4, tq = pqTq & 15;
        var tab = new Int32Array(64);
        for (var qi = 0; qi < 64; qi++) {
          var val;
          if (prec === 0) val = buf[qp++];
          else { val = (buf[qp] << 8) | buf[qp + 1]; qp += 2; }
          tab[ZIGZAG[qi]] = val;
        }
        qtables[tq] = tab;
      }
    } else if (m === 0xC4) { // DHT
      var hp = seg.start;
      while (hp < seg.end) {
        var tcTh = buf[hp++];
        var cls = tcTh >> 4, id = tcTh & 15;
        var counts = new Int32Array(16);
        var total = 0;
        for (var hi = 0; hi < 16; hi++) { counts[hi] = buf[hp++]; total += counts[hi]; }
        var vals = new Uint8Array(total);
        for (var vi = 0; vi < total; vi++) vals[vi] = buf[hp++];
        huff[cls + ':' + id] = buildHuffman(counts, vals);
      }
    } else if (m === 0xC0) { // SOF0 baseline
      if (frame) fail('multiple SOF frames are not supported');
      if (buf[seg.start] !== 8) fail('only 8-bit precision is supported');
      var H = (buf[seg.start + 1] << 8) | buf[seg.start + 2];
      var W = (buf[seg.start + 3] << 8) | buf[seg.start + 4];
      var nc = buf[seg.start + 5];
      if (nc !== 1 && nc !== 3) fail('only 1 or 3 components are supported');
      var comps = [];
      var cp = seg.start + 6;
      var maxH = 1, maxV = 1;
      for (var ci = 0; ci < nc; ci++) {
        var cid = buf[cp], hv = buf[cp + 1], tq = buf[cp + 2];
        cp += 3;
        var ch = hv >> 4, cv = hv & 15;
        if (ch < 1 || cv < 1 || ch > 4 || cv > 4) fail('invalid sampling factor');
        if (ch > maxH) maxH = ch;
        if (cv > maxV) maxV = cv;
        comps.push({ id: cid, h: ch, v: cv, tq: tq });
      }
      frame = { width: W, height: H, components: comps, maxH: maxH, maxV: maxV };
    } else if (m === 0xC2) {
      fail('progressive JPEG is not supported (baseline SOF0 only)');
    } else if (m === 0xC1) {
      fail('extended sequential JPEG is not supported (baseline SOF0 only)');
    } else if (m === 0xDD) { // DRI
      restartInterval = (buf[seg.start] << 8) | buf[seg.start + 1];
    } else if (m === 0xDA) { // SOS
      if (!frame) fail('SOS before SOF0');
      if (restartInterval) fail('restart intervals are not supported');
      if (scansDecoded) fail('multi-scan JPEG is not supported');
      var ns = buf[seg.start];
      var sp = seg.start + 1;
      var scanComps = [];
      for (var si = 0; si < ns; si++) {
        var sid = buf[sp], tdTa = buf[sp + 1];
        sp += 2;
        var comp = null;
        for (var fi = 0; fi < frame.components.length; fi++) {
          if (frame.components[fi].id === sid) { comp = frame.components[fi]; break; }
        }
        if (!comp) fail('unknown component id ' + sid);
        scanComps.push({ comp: comp, dc: huff['0:' + (tdTa >> 4)], ac: huff['1:' + (tdTa & 15)] });
      }
      var ss = buf[sp], se = buf[sp + 1], ahAl = buf[sp + 2];
      if (ss !== 0 || se !== 63 || ahAl !== 0) fail('only baseline sequential scans are supported');
      if (ns !== frame.components.length) fail('only interleaved scans are supported');
      var mcuW = 8 * frame.maxH, mcuH = 8 * frame.maxV;
      var mcusX = Math.ceil(frame.width / mcuW), mcusY = Math.ceil(frame.height / mcuH);
      // Allocate component block grids and coefficient buffers.
      for (var fi2 = 0; fi2 < frame.components.length; fi2++) {
        var fc = frame.components[fi2];
        fc.blocksX = mcusX * fc.h;
        fc.blocksY = mcusY * fc.v;
        fc.coeffs = new Float32Array(fc.blocksX * fc.blocksY * 64);
        fc.pred = { dc: 0 };
      }
      var br = new BitReader(buf, pos, buf.length);
      for (var my = 0; my < mcusY; my++) {
        for (var mx = 0; mx < mcusX; mx++) {
          for (var sc = 0; sc < scanComps.length; sc++) {
            var sco = scanComps[sc];
            var c2 = sco.comp;
            if (!sco.dc || !sco.ac) fail('missing Huffman table for component');
            var qtab = qtables[c2.tq];
            if (!qtab) fail('missing quantisation table ' + c2.tq);
            for (var by = 0; by < c2.v; by++) {
              for (var bx = 0; bx < c2.h; bx++) {
                var blockIdx = ((my * c2.v + by) * c2.blocksX + (mx * c2.h + bx)) * 64;
                decodeBlock(br, c2, sco.dc, sco.ac, qtab, c2.pred, c2.coeffs, blockIdx);
              }
            }
          }
        }
      }
      pos = br.pos;
      scansDecoded++;
    }
    // other markers (APPn, COM, DNL...) are skipped via pos = segEnd
  }
  if (!frame || !scansDecoded) fail('no image scan found');

  // IDCT each component plane.
  for (var ci2 = 0; ci2 < frame.components.length; ci2++) {
    var comp2 = frame.components[ci2];
    var pw = comp2.blocksX * 8, ph = comp2.blocksY * 8;
    var plane = new Float32Array(pw * ph);
    for (var bby = 0; bby < comp2.blocksY; bby++) {
      for (var bbx = 0; bbx < comp2.blocksX; bbx++) {
        var bo = (bby * comp2.blocksX + bbx) * 64;
        idctBlock(comp2.coeffs, bo, plane, pw, bbx * 8, bby * 8);
      }
    }
    comp2.plane = plane;
    comp2.pw = pw;
    comp2.ph = ph;
    comp2.cw = Math.ceil(frame.width * comp2.h / frame.maxH);
    comp2.ch = Math.ceil(frame.height * comp2.v / frame.maxV);
    comp2.coeffs = null;
  }

  var W2 = frame.width, H2 = frame.height;
  var rgba = new Uint8ClampedArray(W2 * H2 * 4);
  var comps2 = frame.components;
  if (comps2.length === 1) {
    var only = comps2[0];
    for (var y = 0; y < H2; y++) {
      var sy = (y + 0.5) * only.v / frame.maxV - 0.5;
      for (var x = 0; x < W2; x++) {
        var sx = (x + 0.5) * only.h / frame.maxH - 0.5;
        var g = samplePlane(only.plane, only.pw, only.ph, sx, sy);
        var o = (y * W2 + x) * 4;
        rgba[o] = g; rgba[o + 1] = g; rgba[o + 2] = g; rgba[o + 3] = 255;
      }
    }
  } else {
    var Yc = comps2[0], Cb = null, Cr = null;
    for (var cj = 1; cj < comps2.length; cj++) {
      if (cj === 1) Cb = comps2[cj]; else Cr = comps2[cj];
    }
    for (var yy = 0; yy < H2; yy++) {
      var ysy = (yy + 0.5) * Yc.v / frame.maxV - 0.5;
      var cby = (yy + 0.5) * Cb.v / frame.maxV - 0.5;
      var cry = (yy + 0.5) * Cr.v / frame.maxV - 0.5;
      for (var xx = 0; xx < W2; xx++) {
        var xsx = (xx + 0.5) * Yc.h / frame.maxH - 0.5;
        var cbx = (xx + 0.5) * Cb.h / frame.maxH - 0.5;
        var crx = (xx + 0.5) * Cr.h / frame.maxH - 0.5;
        var Yv = samplePlane(Yc.plane, Yc.pw, Yc.ph, xsx, ysy);
        var Cbv = samplePlane(Cb.plane, Cb.pw, Cb.ph, cbx, cby) - 128;
        var Crv = samplePlane(Cr.plane, Cr.pw, Cr.ph, crx, cry) - 128;
        var r = Yv + 1.402 * Crv;
        var g2 = Yv - 0.344136 * Cbv - 0.714136 * Crv;
        var b2 = Yv + 1.772 * Cbv;
        var oo = (yy * W2 + xx) * 4;
        rgba[oo] = r < 0 ? 0 : (r > 255 ? 255 : Math.round(r));
        rgba[oo + 1] = g2 < 0 ? 0 : (g2 > 255 ? 255 : Math.round(g2));
        rgba[oo + 2] = b2 < 0 ? 0 : (b2 > 255 ? 255 : Math.round(b2));
        rgba[oo + 3] = 255;
      }
    }
  }
  return { rgba: rgba, width: W2, height: H2 };
}

// Bilinear downscale mirroring the browser upload path (max side <= maxSide).
function resizeRgbaBilinear(srcRgba, width, height, maxSide) {
  var scale = Math.min(1, maxSide / Math.max(width, height));
  var nw = Math.max(1, Math.round(width * scale));
  var nh = Math.max(1, Math.round(height * scale));
  if (nw === width && nh === height) {
    return { rgba: new Uint8ClampedArray(srcRgba), width: width, height: height };
  }
  var out = new Uint8ClampedArray(nw * nh * 4);
  for (var y = 0; y < nh; y++) {
    var sy = (y + 0.5) * height / nh - 0.5;
    if (sy < 0) sy = 0; else if (sy > height - 1) sy = height - 1;
    var y0 = Math.floor(sy), y1 = y0 + 1 < height ? y0 + 1 : y0, fy = sy - y0;
    for (var x = 0; x < nw; x++) {
      var sx = (x + 0.5) * width / nw - 0.5;
      if (sx < 0) sx = 0; else if (sx > width - 1) sx = width - 1;
      var x0 = Math.floor(sx), x1 = x0 + 1 < width ? x0 + 1 : x0, fx = sx - x0;
      for (var ch = 0; ch < 3; ch++) {
        var a = srcRgba[(y0 * width + x0) * 4 + ch];
        var b = srcRgba[(y0 * width + x1) * 4 + ch];
        var c = srcRgba[(y1 * width + x0) * 4 + ch];
        var d = srcRgba[(y1 * width + x1) * 4 + ch];
        var v = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
        out[(y * nw + x) * 4 + ch] = Math.round(v);
      }
      out[(y * nw + x) * 4 + 3] = 255;
    }
  }
  return { rgba: out, width: nw, height: nh };
}

module.exports = { decodeJpeg: decodeJpeg, resizeRgbaBilinear: resizeRgbaBilinear };
