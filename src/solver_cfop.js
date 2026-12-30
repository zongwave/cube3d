(function (root) {
  'use strict';

  var CM = root.CubeModel;
  var LBL = root.CubeSolver;
  /* NODE_ONLY_START */
  if (!CM) { CM = require('./model.js').CubeModel; root.CubeModel = CM; }
  if (!LBL) { LBL = require('./solver.js').CubeSolver; root.CubeSolver = LBL; }
  /* NODE_ONLY_END */
  if (!CM) throw new Error('CubeModel is required before CubeSolverCFOP');

  var METHOD = 'CFOP';
  var STAGE = {
    CROSS: '\u5341\u5b57(\u767d)',
    F2L: ['F2L-1', 'F2L-2', 'F2L-3', 'F2L-4'],
    OLL_E: 'OLL-\u68f1\u671d\u5411',
    OLL_C: 'OLL-\u89d2\u671d\u5411',
    PLL_C: 'PLL-\u89d2\u6392\u5217',
    PLL_E: 'PLL-\u68f1\u6392\u5217'
  };

  var N = {
    U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0],
    L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1]
  };
  var NORMALS = [N.U, N.D, N.R, N.L, N.F, N.B];

  // ---------------------------------------------------------------------
  // Embedded case tables.  They were generated once with the same
  // CubeModel move engine and then re-verified by tests/cfop.test.js.
  // ---------------------------------------------------------------------
  var SLOT_DATA = {"slotAlgs":[[["R","U'","R'","U2","F'","U'","F"],["R","U'","R'","U","R","U","R'"],["F'","U","F"],["F'","U2","F","U'","R","U","R'"],["F'","U2","F","U2","F'","U","F"],["R","U","R'"],["R","U2","R'","U","R","U","R'"],["F'","U'","F","U","R","U'","R'"],["R","U'","R'","U'","R","U","R'"],["F'","U'","F","U2","F'","U","F"],["R","U2","R'","U","F'","U'","F"],["R","U'","R'"],["F'","U","F","U'","F'","U'","F"],["F'","U","F","U2","R","U","R'"],["F'","U'","F","U'","F'","U'","F"],["R","U","R'","U2","R","U'","R'"],["R","U'","R'","U2","R","U'","R'"],["R","U'","R'","U'","F'","U'","F"],["R","U2","R'","U2","R","U'","R'"],["F'","U'","F"],["R","U","R'","F'","U2","F","R","U","R'"],["R","U2","R'","U'","R","U","R'"],["F'","U2","F","U","F'","U'","F"],["R","U","R'","F'","U","F","R","U","R'"],["R","U","R'","F'","U'","F"],["R","U2","R'","U","R","U'","R'"],["R","U2","R'","F'","U2","F","U'","R","U","R'"],["F'","U2","F","R","U","R'"],["F'","U'","F","R","U","R'"],["F'","U2","F","U'","F'","U","F"],["R","U","R'","U'","F'","U'","F"],["F'","U","F","U","R","U'","R'"],["F'","U","F","U'","R","U2","R'","U2","R","U'","R'"],["R","U'","R'","F'","U'","F"],["F'","U2","F","R","U2","R'"],["R","U'","R'","U'","R","U","R'","U2","R","U'","R'"],["F'","U","F","R","U'","R'","U2","R","U","R'"],["R","U2","R'","F'","U2","F"],["F'","U","F","R","U","R'"],["R","U'","R'","U","R","U2","R'","U","R","U'","R'"],["R","U'","R'","F'","U","F","U2","F'","U'","F"]],[["B","U'","B'","U2","R'","U'","R"],["B","U'","B'","U","B","U","B'"],["R'","U","R"],["R'","U2","R","U'","B","U","B'"],["R'","U2","R","U2","R'","U","R"],["B","U","B'"],["B","U2","B'","U","B","U","B'"],["R'","U'","R","U","B","U'","B'"],["B","U'","B'","U'","B","U","B'"],["R'","U'","R","U2","R'","U","R"],["B","U2","B'","U","R'","U'","R"],["B","U'","B'"],["R'","U","R","U'","R'","U'","R"],["R'","U","R","U2","B","U","B'"],["R'","U'","R","U'","R'","U'","R"],["B","U","B'","U2","B","U'","B'"],["B","U'","B'","U2","B","U'","B'"],["B","U'","B'","U'","R'","U'","R"],["B","U2","B'","U2","B","U'","B'"],["R'","U'","R"],["B","U","B'","R'","U2","R","B","U","B'"],["B","U2","B'","U'","B","U","B'"],["R'","U2","R","U","R'","U'","R"],["B","U","B'","R'","U","R","B","U","B'"],["B","U","B'","R'","U'","R"],["B","U2","B'","U","B","U'","B'"],["B","U2","B'","R'","U2","R","U'","B","U","B'"],["R'","U2","R","B","U","B'"],["R'","U'","R","B","U","B'"],["R'","U2","R","U'","R'","U","R"],["B","U","B'","U'","R'","U'","R"],["R'","U","R","U","B","U'","B'"],["R'","U","R","U'","B","U2","B'","U2","B","U'","B'"],["B","U'","B'","R'","U'","R"],["R'","U2","R","B","U2","B'"],["B","U'","B'","U'","B","U","B'","U2","B","U'","B'"],["R'","U","R","B","U'","B'","U2","B","U","B'"],["B","U2","B'","R'","U2","R"],["R'","U","R","B","U","B'"],["B","U'","B'","U","B","U2","B'","U","B","U'","B'"],["B","U'","B'","R'","U","R","U2","R'","U'","R"]],[["L","U'","L'","U2","B'","U'","B"],["L","U'","L'","U","L","U","L'"],["B'","U","B"],["B'","U2","B","U'","L","U","L'"],["B'","U2","B","U2","B'","U","B"],["L","U","L'"],["L","U2","L'","U","L","U","L'"],["B'","U'","B","U","L","U'","L'"],["L","U'","L'","U'","L","U","L'"],["B'","U'","B","U2","B'","U","B"],["L","U2","L'","U","B'","U'","B"],["L","U'","L'"],["B'","U","B","U'","B'","U'","B"],["B'","U","B","U2","L","U","L'"],["B'","U'","B","U'","B'","U'","B"],["L","U","L'","U2","L","U'","L'"],["L","U'","L'","U2","L","U'","L'"],["L","U'","L'","U'","B'","U'","B"],["L","U2","L'","U2","L","U'","L'"],["B'","U'","B"],["L","U","L'","B'","U2","B","L","U","L'"],["L","U2","L'","U'","L","U","L'"],["B'","U2","B","U","B'","U'","B"],["L","U","L'","B'","U","B","L","U","L'"],["L","U","L'","B'","U'","B"],["L","U2","L'","U","L","U'","L'"],["L","U2","L'","B'","U2","B","U'","L","U","L'"],["B'","U2","B","L","U","L'"],["B'","U'","B","L","U","L'"],["B'","U2","B","U'","B'","U","B"],["L","U","L'","U'","B'","U'","B"],["B'","U","B","U","L","U'","L'"],["B'","U","B","U'","L","U2","L'","U2","L","U'","L'"],["L","U'","L'","B'","U'","B"],["B'","U2","B","L","U2","L'"],["L","U'","L'","U'","L","U","L'","U2","L","U'","L'"],["B'","U","B","L","U'","L'","U2","L","U","L'"],["L","U2","L'","B'","U2","B"],["B'","U","B","L","U","L'"],["L","U'","L'","U","L","U2","L'","U","L","U'","L'"],["L","U'","L'","B'","U","B","U2","B'","U'","B"]],[["F","U'","F'","U2","L'","U'","L"],["F","U'","F'","U","F","U","F'"],["L'","U","L"],["L'","U2","L","U'","F","U","F'"],["L'","U2","L","U2","L'","U","L"],["F","U","F'"],["F","U2","F'","U","F","U","F'"],["L'","U'","L","U","F","U'","F'"],["F","U'","F'","U'","F","U","F'"],["L'","U'","L","U2","L'","U","L"],["F","U2","F'","U","L'","U'","L"],["F","U'","F'"],["L'","U","L","U'","L'","U'","L"],["L'","U","L","U2","F","U","F'"],["L'","U'","L","U'","L'","U'","L"],["F","U","F'","U2","F","U'","F'"],["F","U'","F'","U2","F","U'","F'"],["F","U'","F'","U'","L'","U'","L"],["F","U2","F'","U2","F","U'","F'"],["L'","U'","L"],["F","U","F'","L'","U2","L","F","U","F'"],["F","U2","F'","U'","F","U","F'"],["L'","U2","L","U","L'","U'","L"],["F","U","F'","L'","U","L","F","U","F'"],["F","U","F'","L'","U'","L"],["F","U2","F'","U","F","U'","F'"],["F","U2","F'","L'","U2","L","U'","F","U","F'"],["L'","U2","L","F","U","F'"],["L'","U'","L","F","U","F'"],["L'","U2","L","U'","L'","U","L"],["F","U","F'","U'","L'","U'","L"],["L'","U","L","U","F","U'","F'"],["L'","U","L","U'","F","U2","F'","U2","F","U'","F'"],["F","U'","F'","L'","U'","L"],["L'","U2","L","F","U2","F'"],["F","U'","F'","U'","F","U","F'","U2","F","U'","F'"],["L'","U","L","F","U'","F'","U2","F","U","F'"],["F","U2","F'","L'","U2","L"],["L'","U","L","F","U","F'"],["F","U'","F'","U","F","U2","F'","U","F","U'","F'"],["F","U'","F'","L'","U","L","U2","L'","U'","L"]]],"slotCaseNos":[[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41],[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41],[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41],[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41]],"tables":[{"5874":[2,21,22],"5877":[3,20,21],"5922":[2,23,24],"5927":[2,22,23],"5934":[1,25,26],"5938":[0,24,25],"5972":[3,27,28],"5974":[2,26,27],"5982":[0,28,29],"5984":[3,29,30],"6360":[3,1,2],"6363":[2,0,1],"6408":[1,3,4],"6413":[3,2,3],"6420":[2,5,6],"6424":[1,4,5],"6458":[0,7,8],"6460":[3,6,7],"6468":[0,8,9],"6470":[1,9,10],"6684":[1,11,12],"6687":[3,10,11],"6732":[2,13,14],"6737":[1,12,13],"6744":[3,15,16],"6748":[1,14,15],"6782":[0,17,18],"6784":[3,16,17],"6792":[3,18,19],"6794":[2,19,20],"7818":[1,23,24],"7821":[1,22,23],"7866":[3,28,29],"7871":[2,29,30],"7878":[1,21,22],"7882":[2,20,21],"7916":[2,27,28],"7918":[1,26,27],"7926":[0,25,26],"7928":[3,24,25],"8304":[1,13,14],"8307":[0,12,13],"8352":[2,18,19],"8357":[1,19,20],"8364":[0,11,12],"8368":[2,10,11],"8402":[3,17,18],"8404":[2,16,17],"8412":[2,15,16],"8414":[0,14,15],"8466":[0,3,4],"8469":[2,2,3],"8514":[3,8,9],"8519":[0,9,10],"8526":[2,1,2],"8530":[1,0,1],"8564":[3,7,8],"8566":[2,6,7],"8574":[1,5,6],"8576":[0,4,5],"19644":[3,31,32],"19647":[0,30,31],"19692":[0,31,32],"19697":[1,30,31],"19704":[2,31,32],"19708":[3,30,31],"19742":[3,32,33],"19752":[1,31,32],"19754":[2,30,31],"19806":[0,38,39],"19809":[1,37,38],"19854":[1,38,39],"19859":[2,37,38],"19866":[3,38,39],"19870":[0,37,38],"19904":[3,40,41],"19906":[3,39,40],"19914":[2,38,39],"19916":[3,37,38],"20130":[2,34,35],"20133":[3,33,34],"20178":[3,34,35],"20183":[0,33,34],"20190":[1,34,35],"20194":[2,33,34],"20228":[3,36,37],"20230":[3,35,36],"20238":[0,34,35],"20240":[1,33,34],"23370":[2,25,26],"23373":[1,24,25],"23418":[3,21,22],"23423":[0,20,21],"23430":[1,28,29],"23434":[0,29,30],"23468":[0,27,28],"23470":[3,26,27],"23478":[3,23,24],"23480":[3,22,23],"23694":[0,15,16],"23697":[2,14,15],"23742":[2,11,12],"23747":[0,10,11],"23754":[0,18,19],"23758":[3,19,20],"23792":[1,17,18],"23794":[0,16,17],"23802":[3,13,14],"23804":[2,12,13],"24180":[3,5,6],"24183":[2,4,5],"24228":[0,1,2],"24233":[3,0,1],"24240":[1,8,9],"24244":[2,9,10],"24278":[1,7,8],"24280":[0,6,7],"24288":[2,3,4],"24290":[0,2,3],"25314":[2,28,29],"25317":[1,29,30],"25362":[3,25,26],"25367":[2,24,25],"25374":[0,23,24],"25378":[0,22,23],"25412":[1,27,28],"25414":[0,26,27],"25422":[0,21,22],"25424":[1,20,21],"25638":[2,8,9],"25641":[3,9,10],"25686":[0,5,6],"25691":[3,4,5],"25698":[3,3,4],"25702":[1,2,3],"25736":[2,7,8],"25738":[1,6,7],"25746":[1,1,2],"25748":[0,0,1],"25962":[1,18,19],"25965":[0,19,20],"26010":[1,15,16],"26015":[3,14,15],"26022":[0,13,14],"26026":[3,12,13],"26060":[2,17,18],"26062":[1,16,17],"26070":[3,11,12],"26072":[1,10,11]},{"5874":[0,20,21],"5877":[3,21,22],"5922":[3,22,23],"5927":[3,23,24],"5934":[1,24,25],"5938":[2,25,26],"5960":[0,27,28],"5963":[3,26,27],"5982":[0,29,30],"5984":[1,28,29],"6360":[3,0,1],"6363":[0,1,2],"6408":[0,2,3],"6413":[2,3,4],"6420":[2,4,5],"6424":[3,5,6],"6446":[1,7,8],"6449":[0,6,7],"6468":[2,9,10],"6470":[1,8,9],"6684":[0,10,11],"6687":[2,11,12],"6732":[2,12,13],"6737":[3,13,14],"6744":[2,14,15],"6748":[0,15,16],"6770":[1,17,18],"6773":[0,16,17],"6792":[3,19,20],"6794":[0,18,19],"7818":[2,22,23],"7821":[2,23,24],"7866":[3,29,30],"7871":[0,28,29],"7878":[3,20,21],"7882":[2,21,22],"7904":[3,27,28],"7907":[2,26,27],"7926":[0,24,25],"7928":[1,25,26],"8304":[1,12,13],"8307":[2,13,14],"8352":[2,19,20],"8357":[3,18,19],"8364":[3,10,11],"8368":[1,11,12],"8390":[0,17,18],"8393":[3,16,17],"8412":[1,14,15],"8414":[3,15,16],"8466":[3,2,3],"8469":[1,3,4],"8514":[1,9,10],"8519":[0,8,9],"8526":[2,0,1],"8530":[3,1,2],"8552":[0,7,8],"8555":[3,6,7],"8574":[1,4,5],"8576":[2,5,6],"17700":[1,30,31],"17703":[0,31,32],"17748":[2,30,31],"17753":[1,31,32],"17760":[0,30,31],"17764":[3,31,32],"17786":[3,32,33],"17808":[3,30,31],"17810":[2,31,32],"17862":[0,33,34],"17865":[3,34,35],"17910":[1,33,34],"17915":[0,34,35],"17922":[3,33,34],"17926":[2,34,35],"17948":[3,36,37],"17951":[3,35,36],"17970":[2,33,34],"17972":[1,34,35],"18348":[2,37,38],"18351":[1,38,39],"18396":[3,37,38],"18401":[2,38,39],"18408":[1,37,38],"18412":[0,38,39],"18434":[3,40,41],"18437":[3,39,40],"18456":[0,37,38],"18458":[3,38,39],"23370":[2,24,25],"23373":[3,25,26],"23418":[1,20,21],"23423":[0,21,22],"23430":[1,29,30],"23434":[2,28,29],"23456":[1,27,28],"23459":[0,26,27],"23478":[0,22,23],"23480":[0,23,24],"23694":[3,14,15],"23697":[1,15,16],"23742":[1,10,11],"23747":[3,11,12],"23754":[0,19,20],"23758":[1,18,19],"23780":[2,17,18],"23783":[1,16,17],"23802":[3,12,13],"23804":[0,13,14],"24180":[3,4,5],"24183":[0,5,6],"24228":[0,0,1],"24233":[1,1,2],"24240":[3,9,10],"24244":[2,8,9],"24266":[2,7,8],"24269":[1,6,7],"24288":[1,2,3],"24290":[3,3,4],"25314":[2,29,30],"25317":[3,28,29],"25362":[3,24,25],"25367":[0,25,26],"25374":[1,22,23],"25378":[1,23,24],"25400":[2,27,28],"25403":[1,26,27],"25422":[2,20,21],"25424":[1,21,22],"25638":[0,9,10],"25641":[3,8,9],"25686":[0,4,5],"25691":[1,5,6],"25698":[2,2,3],"25702":[0,3,4],"25724":[3,7,8],"25727":[2,6,7],"25746":[1,0,1],"25748":[2,1,2],"25962":[1,19,20],"25965":[2,18,19],"26010":[0,14,15],"26015":[2,15,16],"26022":[0,12,13],"26026":[1,13,14],"26048":[3,17,18],"26051":[2,16,17],"26070":[2,10,11],"26072":[0,11,12]},{"183":[3,32,33],"204":[1,31,32],"207":[2,30,31],"252":[2,31,32],"257":[3,30,31],"264":[0,31,32],"268":[1,30,31],"312":[3,31,32],"314":[0,30,31],"507":[3,40,41],"509":[3,39,40],"528":[2,38,39],"531":[3,37,38],"576":[3,38,39],"581":[0,37,38],"588":[1,38,39],"592":[2,37,38],"636":[0,38,39],"638":[1,37,38],"831":[3,36,37],"833":[3,35,36],"852":[0,34,35],"855":[1,33,34],"900":[1,34,35],"905":[2,33,34],"912":[3,34,35],"916":[0,33,34],"960":[2,34,35],"962":[3,33,34],"5853":[1,27,28],"5855":[0,26,27],"5874":[0,21,22],"5877":[1,20,21],"5922":[0,23,24],"5927":[0,22,23],"5934":[3,25,26],"5938":[2,24,25],"5982":[2,28,29],"5984":[1,29,30],"6339":[2,7,8],"6341":[1,6,7],"6360":[1,1,2],"6363":[0,0,1],"6408":[3,3,4],"6413":[1,2,3],"6420":[0,5,6],"6424":[3,4,5],"6468":[2,8,9],"6470":[3,9,10],"6663":[2,17,18],"6665":[1,16,17],"6684":[3,11,12],"6687":[1,10,11],"6732":[0,13,14],"6737":[3,12,13],"6744":[1,15,16],"6748":[3,14,15],"6792":[1,18,19],"6794":[0,19,20],"7797":[0,27,28],"7799":[3,26,27],"7818":[3,23,24],"7821":[3,22,23],"7866":[1,28,29],"7871":[0,29,30],"7878":[3,21,22],"7882":[0,20,21],"7926":[2,25,26],"7928":[1,24,25],"8283":[1,17,18],"8285":[0,16,17],"8304":[3,13,14],"8307":[2,12,13],"8352":[0,18,19],"8357":[3,19,20],"8364":[2,11,12],"8368":[0,10,11],"8412":[0,15,16],"8414":[2,14,15],"8445":[1,7,8],"8447":[0,6,7],"8466":[2,3,4],"8469":[0,2,3],"8514":[1,8,9],"8519":[2,9,10],"8526":[0,1,2],"8530":[3,0,1],"8574":[3,5,6],"8576":[2,4,5],"23349":[2,27,28],"23351":[1,26,27],"23370":[0,25,26],"23373":[3,24,25],"23418":[1,21,22],"23423":[2,20,21],"23430":[3,28,29],"23434":[2,29,30],"23478":[1,23,24],"23480":[1,22,23],"23673":[3,17,18],"23675":[2,16,17],"23694":[2,15,16],"23697":[0,14,15],"23742":[0,11,12],"23747":[2,10,11],"23754":[2,18,19],"23758":[1,19,20],"23802":[1,13,14],"23804":[0,12,13],"24159":[3,7,8],"24161":[2,6,7],"24180":[1,5,6],"24183":[0,4,5],"24228":[2,1,2],"24233":[1,0,1],"24240":[3,8,9],"24244":[0,9,10],"24288":[0,3,4],"24290":[2,2,3],"25293":[3,27,28],"25295":[2,26,27],"25314":[0,28,29],"25317":[3,29,30],"25362":[1,25,26],"25367":[0,24,25],"25374":[2,23,24],"25378":[2,22,23],"25422":[2,21,22],"25424":[3,20,21],"25617":[0,7,8],"25619":[3,6,7],"25638":[0,8,9],"25641":[1,9,10],"25686":[2,5,6],"25691":[1,4,5],"25698":[1,3,4],"25702":[3,2,3],"25746":[3,1,2],"25748":[2,0,1],"25941":[0,17,18],"25943":[3,16,17],"25962":[3,18,19],"25965":[2,19,20],"26010":[3,15,16],"26015":[1,14,15],"26022":[2,13,14],"26026":[1,12,13],"26070":[1,11,12],"26072":[3,10,11]},{"2139":[3,32,33],"2148":[3,30,31],"2151":[2,31,32],"2196":[0,30,31],"2201":[3,31,32],"2208":[2,30,31],"2212":[1,31,32],"2256":[1,30,31],"2258":[0,31,32],"2463":[3,36,37],"2464":[3,35,36],"2472":[2,33,34],"2475":[1,34,35],"2520":[3,33,34],"2525":[2,34,35],"2532":[1,33,34],"2536":[0,34,35],"2580":[0,33,34],"2582":[3,34,35],"2625":[3,40,41],"2626":[3,39,40],"2634":[0,37,38],"2637":[3,38,39],"2682":[1,37,38],"2687":[0,38,39],"2694":[3,37,38],"2698":[2,38,39],"2742":[2,37,38],"2744":[1,38,39],"5865":[2,27,28],"5866":[1,26,27],"5874":[2,20,21],"5877":[1,21,22],"5922":[1,22,23],"5927":[1,23,24],"5934":[3,24,25],"5938":[0,25,26],"5982":[2,29,30],"5984":[3,28,29],"6351":[3,7,8],"6352":[2,6,7],"6360":[1,0,1],"6363":[2,1,2],"6408":[2,2,3],"6413":[0,3,4],"6420":[0,4,5],"6424":[1,5,6],"6468":[0,9,10],"6470":[3,8,9],"6675":[3,17,18],"6676":[2,16,17],"6684":[2,10,11],"6687":[0,11,12],"6732":[0,12,13],"6737":[1,13,14],"6744":[0,14,15],"6748":[2,15,16],"6792":[1,19,20],"6794":[2,18,19],"7809":[1,27,28],"7810":[0,26,27],"7818":[0,22,23],"7821":[0,23,24],"7866":[1,29,30],"7871":[2,28,29],"7878":[1,20,21],"7882":[0,21,22],"7926":[2,24,25],"7928":[3,25,26],"8295":[2,17,18],"8296":[1,16,17],"8304":[3,12,13],"8307":[0,13,14],"8352":[0,19,20],"8357":[1,18,19],"8364":[1,10,11],"8368":[3,11,12],"8412":[3,14,15],"8414":[1,15,16],"8457":[2,7,8],"8458":[1,6,7],"8466":[1,2,3],"8469":[3,3,4],"8514":[3,9,10],"8519":[2,8,9],"8526":[0,0,1],"8530":[1,1,2],"8574":[3,4,5],"8576":[0,5,6],"23361":[3,27,28],"23362":[2,26,27],"23370":[0,24,25],"23373":[1,25,26],"23418":[3,20,21],"23423":[2,21,22],"23430":[3,29,30],"23434":[0,28,29],"23478":[2,22,23],"23480":[2,23,24],"23685":[0,17,18],"23686":[3,16,17],"23694":[1,14,15],"23697":[3,15,16],"23742":[3,10,11],"23747":[1,11,12],"23754":[2,19,20],"23758":[3,18,19],"23802":[1,12,13],"23804":[2,13,14],"24171":[0,7,8],"24172":[3,6,7],"24180":[1,4,5],"24183":[2,5,6],"24228":[2,0,1],"24233":[3,1,2],"24240":[1,9,10],"24244":[0,8,9],"24288":[3,2,3],"24290":[1,3,4],"25305":[0,27,28],"25306":[3,26,27],"25314":[0,29,30],"25317":[1,28,29],"25362":[1,24,25],"25367":[2,25,26],"25374":[3,22,23],"25378":[3,23,24],"25422":[0,20,21],"25424":[3,21,22],"25629":[1,7,8],"25630":[0,6,7],"25638":[2,9,10],"25641":[1,8,9],"25686":[2,4,5],"25691":[3,5,6],"25698":[0,2,3],"25702":[2,3,4],"25746":[3,0,1],"25748":[0,1,2],"25953":[1,17,18],"25954":[0,16,17],"25962":[3,19,20],"25965":[0,18,19],"26010":[2,14,15],"26015":[0,15,16],"26022":[2,12,13],"26026":[3,13,14],"26070":[0,10,11],"26072":[2,11,12]}]};
  var TABLES = {"EO":{"1001":{"moves":["B'","U'","R'","U","R","B","U'"],"label":"inv inv:B' U' R' U R B + AUF U"},"1010":{"moves":["U'","B'","R'","U'","R","U","B","U'"],"label":"AUF U + inv B' U' R' U R B + AUF U"},"1100":{"moves":["U","B'","U'","R'","U","R","B","U'"],"label":"AUF U' + inv inv:B' U' R' U R B + AUF U"},"1111":{"moves":[],"label":"已朝向"},"0000":{"moves":["F","R'","F'","R","U2","F","R'","F'","R2","U2","R'","U'"],"label":"inv R U2 R2 F R F' U2 R' F R F' + AUF U"},"0011":{"moves":["F","U","R","U'","R'","F'","U'"],"label":"inv F R U R' U' F' + AUF U"},"0110":{"moves":["U2","B'","U'","R'","U","R","B","U'"],"label":"AUF U2 + inv inv:B' U' R' U R B + AUF U"},"0101":{"moves":["B'","R'","U'","R","U","B","U'"],"label":"inv B' U' R' U R B + AUF U"}},"CO":{"1001":{"moves":["U","R2","D","R'","U2","R","D'","R'","U2","R'","U'"],"label":"AUF U' + inv inv:R2 D R' U2 R D' R' U2 R' + AUF U"},"1012":{"moves":["U","R'","U'","R","U'","R'","U2","R","U'"],"label":"AUF U' + inv inv:R' U' R U' R' U2 R + AUF U"},"1020":{"moves":["U","R","U2","R","D","R'","U2","R","D'","R2","U'"],"label":"AUF U' + inv R2 D R' U2 R D' R' U2 R' + AUF U"},"1100":{"moves":["R'","U2","R","U","R'","U","R2","U2","R'","U'","R","U'","R'","U'"],"label":"inv R U R' U R U2 R2 U' R U' R' U2 R + AUF U"},"1111":{"moves":["R","U","R'","U","R","U'","R'","U","R","U2","R'","U'"],"label":"inv inv:R U R' U R U' R' U R U2 R' + AUF U"},"1122":{"moves":["U'","R'","U2","R2","U","R2","U","R2","U2","R'","U'"],"label":"AUF U + inv R U2 R2 U' R2 U' R2 U2 R + AUF U"},"1202":{"moves":["R'","U'","R","U'","R'","U2","R","U'"],"label":"inv inv:R' U' R U' R' U2 R + AUF U"},"1210":{"moves":["R","U2","R'","U'","R","U'","R'","U'"],"label":"inv R U R' U R U2 R' + AUF U"},"1221":{"moves":["U2","R'","U2","R2","U","R2","U","R2","U2","R'","U'"],"label":"AUF U2 + inv R U2 R2 U' R2 U' R2 U2 R + AUF U"},"2002":{"moves":["U","R'","U2","R","U","R'","U","R2","U2","R'","U'","R","U'","R'","U'"],"label":"AUF U' + inv R U R' U R U2 R2 U' R U' R' U2 R + AUF U"},"2010":{"moves":["U'","R","U2","R","D","R'","U2","R","D'","R2","U'"],"label":"AUF U + inv R2 D R' U2 R D' R' U2 R' + AUF U"},"2021":{"moves":["R","U","R'","U","R","U2","R'","U'"],"label":"inv inv:R U R' U R U2 R' + AUF U"},"2101":{"moves":["U2","R'","U2","R","U","R'","U","R","U'"],"label":"AUF U2 + inv R' U' R U' R' U2 R + AUF U"},"2112":{"moves":["R'","U2","R2","U","R2","U","R2","U2","R'","U'"],"label":"inv R U2 R2 U' R2 U' R2 U2 R + AUF U"},"2120":{"moves":["U","R'","U2","R","U","R'","U","R","U'"],"label":"AUF U' + inv R' U' R U' R' U2 R + AUF U"},"2200":{"moves":["R2","D","R'","U2","R","D'","R'","U2","R'","U'"],"label":"inv inv:R2 D R' U2 R D' R' U2 R' + AUF U"},"2211":{"moves":["U","R'","U2","R2","U","R2","U","R2","U2","R'","U'"],"label":"AUF U' + inv R U2 R2 U' R2 U' R2 U2 R + AUF U"},"2222":{"moves":["R","U2","R'","U'","R","U","R'","U'","R","U'","R'","U'"],"label":"inv R U R' U R U' R' U R U2 R' + AUF U"},"0000":{"moves":[],"label":"已朝向"},"0201":{"moves":["R","U2","R","D","R'","U2","R","D'","R2","U'"],"label":"inv R2 D R' U2 R D' R' U2 R' + AUF U"},"0121":{"moves":["R'","U2","R","U","R'","U","R","U'"],"label":"inv R' U' R U' R' U2 R + AUF U"},"0102":{"moves":["U2","R","U2","R","D","R'","U2","R","D'","R2","U'"],"label":"AUF U2 + inv R2 D R' U2 R D' R' U2 R' + AUF U"},"0212":{"moves":["U2","R'","U'","R","U'","R'","U2","R","U'"],"label":"AUF U2 + inv inv:R' U' R U' R' U2 R + AUF U"},"0022":{"moves":["U2","R2","D","R'","U2","R","D'","R'","U2","R'","U'"],"label":"AUF U2 + inv inv:R2 D R' U2 R D' R' U2 R' + AUF U"},"0220":{"moves":["U'","R'","U2","R","U","R'","U","R2","U2","R'","U'","R","U'","R'","U'"],"label":"AUF U + inv R U R' U R U2 R2 U' R U' R' U2 R + AUF U"},"0011":{"moves":["U2","R'","U2","R","U","R'","U","R2","U2","R'","U'","R","U'","R'","U'"],"label":"AUF U2 + inv R U R' U R U2 R2 U' R U' R' U2 R + AUF U"},"0110":{"moves":["U'","R2","D","R'","U2","R","D'","R'","U2","R'","U'"],"label":"AUF U + inv inv:R2 D R' U2 R D' R' U2 R' + AUF U"}},"CP":{"1023":{"moves":["R'","F","R'","B2","R","F'","R'","B2","R2","U'"],"label":"inv(R2 B2 R F R' B2 R F' R) + AUF U"},"1032":{"moves":["F","U","F'","R2","F","U'","F'","U'","R2","U","R2","U","R2","U'"],"label":"inv(R2 U' R2 U' R2 U F U F' R2 F U' F') + AUF U"},"1203":{"moves":["U'","R2","B2","R","F","R'","B2","R","F'","R","U'"],"label":"AUF U + inv(R' F R' B2 R F' R' B2 R2) + AUF U"},"1230":{"moves":["U"],"label":"AUF U'"},"1302":{"moves":["U2","R2","B2","R","F","R'","B2","R","F'","R","U"],"label":"AUF U2 + inv(R' F R' B2 R F' R' B2 R2) + AUF U'"},"1320":{"moves":["R2","B2","R","F","R'","B2","R","F'","R","U2"],"label":"inv(R' F R' B2 R F' R' B2 R2) + AUF U2"},"2013":{"moves":["U2","R2","B2","R","F","R'","B2","R","F'","R","U2"],"label":"AUF U2 + inv(R' F R' B2 R F' R' B2 R2) + AUF U2"},"2031":{"moves":["R2","B2","R","F","R'","B2","R","F'","R","U'"],"label":"inv(R' F R' B2 R F' R' B2 R2) + AUF U"},"2103":{"moves":["L'","U","R'","U2","L","U'","R","L'","U","R'","U2","L","U'","R","U"],"label":"inv(R' U L' U2 R U' L R' U L' U2 R U' L) + AUF U'"},"2130":{"moves":["R'","F","R'","B2","R","F'","R'","B2","R2","U","U'"],"label":"inv(R2 B2 R F R' B2 R F' R) + AUF U' + AUF U"},"2301":{"moves":["U2"],"label":"AUF U2"},"2310":{"moves":["U2","R'","F","R'","B2","R","F'","R'","B2","R2","U'"],"label":"AUF U2 + inv(R2 B2 R F R' B2 R F' R) + AUF U"},"3012":{"moves":["U'"],"label":"AUF U"},"3021":{"moves":["U'","R2","B2","R","F","R'","B2","R","F'","R","U"],"label":"AUF U + inv(R' F R' B2 R F' R' B2 R2) + AUF U'"},"3102":{"moves":["R2","B2","R","F","R'","B2","R","F'","R","U","U'"],"label":"inv(R' F R' B2 R F' R' B2 R2) + AUF U' + AUF U"},"3120":{"moves":["U2","R2","B2","R","F","R'","B2","R","F'","R","U'"],"label":"AUF U2 + inv(R' F R' B2 R F' R' B2 R2) + AUF U"},"3201":{"moves":["R'","F","R'","B2","R","F'","R'","B2","R2","U"],"label":"inv(R2 B2 R F R' B2 R F' R) + AUF U'"},"3210":{"moves":["F","U","F'","R2","F","U'","F'","U'","R2","U","R2","U","R2","U"],"label":"inv(R2 U' R2 U' R2 U F U F' R2 F U' F') + AUF U'"},"0123":{"moves":[],"label":"已归位"},"0213":{"moves":["R2","B2","R","F","R'","B2","R","F'","R","U"],"label":"inv(R' F R' B2 R F' R' B2 R2) + AUF U'"},"0312":{"moves":["R'","F","R'","B2","R","F'","R'","B2","R2","U2"],"label":"inv(R2 B2 R F R' B2 R F' R) + AUF U2"},"0231":{"moves":["U","R'","F","R'","B2","R","F'","R'","B2","R2","U'"],"label":"AUF U' + inv(R2 B2 R F R' B2 R F' R) + AUF U"},"0321":{"moves":["F","U","F'","R2","F","U'","F'","U'","R2","U","R2","U","R2","U2"],"label":"inv(R2 U' R2 U' R2 U F U F' R2 F U' F') + AUF U2"},"0132":{"moves":["U'","R2","B2","R","F","R'","B2","R","F'","R","U2"],"label":"AUF U + inv(R' F R' B2 R F' R' B2 R2) + AUF U2"}}};
  var EP_GRIP = {"1032":{"moves":["R2","U","R","U","R'","U'","R'","U'","R'","U","R'","R2","U'","R'","U'","R","U","R","U","R","U'","R"],"label":"inv(grip0 R U' R U R U R U' R' U' R2) + inv(R' U R' U' R' U' R' U R U R2)"},"1203":{"moves":["B","U'","B","U","B","U","B","U'","B'","U'","B2"],"label":"inv(inv grip1 R U' R U R U R U' R' U' R2)"},"1320":{"moves":["R","U'","R","U","R","U","R","U'","R'","U'","R2"],"label":"inv(inv grip0 R U' R U R U R U' R' U' R2)"},"2013":{"moves":["B2","U","B","U","B'","U'","B'","U'","B'","U","B'"],"label":"inv(grip1 R U' R U R U R U' R' U' R2)"},"2130":{"moves":["F","U'","F","U","F","U","F","U'","F'","U'","F2"],"label":"inv(inv grip3 R U' R U R U R U' R' U' R2)"},"2301":{"moves":["R2","U2","R'","U2","R2","U2","R2","U2","R'","U2","R2"],"label":"inv(grip0 R2 U2 R U2 R2 U2 R2 U2 R U2 R2)"},"3021":{"moves":["R2","U","R","U","R'","U'","R'","U'","R'","U","R'"],"label":"inv(grip0 R U' R U R U R U' R' U' R2)"},"3102":{"moves":["F2","U","F","U","F'","U'","F'","U'","F'","U","F'"],"label":"inv(grip3 R U' R U R U R U' R' U' R2)"},"3210":{"moves":["F","U'","F","U","F","U","F","U'","F'","U'","F2","R2","U'","R'","U'","R","U","R","U","R","U'","R"],"label":"inv(inv grip3 R U' R U R U R U' R' U' R2) + inv(R' U R' U' R' U' R' U R U R2)"},"0123":{"moves":[],"label":"已归位"},"0231":{"moves":["R2","U'","R'","U'","R","U","R","U","R","U'","R"],"label":"inv(R' U R' U' R' U' R' U R U R2)"},"0312":{"moves":["R'","U","R'","U'","R'","U'","R'","U","R","U","R2"],"label":"inv(inv R' U R' U' R' U' R' U R U R2)"}};

  var SOL_PRE = [[], ["U'"], ['U2'], ['U']];
  var U_TURNS = [[], ['U'], ['U2'], ["U'"]];

  // ---------------------------------------------------------------------
  // Search budget.  Every bound the search uses lives here so the
  // quality / time trade-off is explicit and can be swept
  // (tools/cfop_bench.js --pareto).  Defaults reproduce the tuned solver.
  // ---------------------------------------------------------------------
  var BUDGET_PRESETS = {
    minimal: { crossExtra: 2, crossCandLimit: 64, planScoreSlack: 1, maxPlans: 4, f2lKeep: 12, f2lWindow: 12, llCandEvals: 4 },
    fast: { crossExtra: 3, crossCandLimit: 128, planScoreSlack: 1, maxPlans: 12, f2lKeep: 24, f2lWindow: 12, llCandEvals: 8 },
    default: { crossExtra: 4, crossCandLimit: 200, planScoreSlack: 1, maxPlans: 48, f2lKeep: 24, f2lWindow: 12, llCandEvals: 24 },
    deep: { crossExtra: 5, crossCandLimit: 400, planScoreSlack: 1, maxPlans: 96, f2lKeep: 24, f2lWindow: 16, llCandEvals: 24 }
  };
  var BUDGET = {};
  (function () { for (var k in BUDGET_PRESETS.default) BUDGET[k] = BUDGET_PRESETS.default[k]; })();
  function setBudget(b) {
    if (typeof b === 'string') b = BUDGET_PRESETS[b];
    if (!b) return getBudget();
    for (var k in BUDGET_PRESETS.default) if (typeof b[k] === 'number') BUDGET[k] = b[k];
    return getBudget();
  }
  function getBudget() {
    var out = {};
    for (var k in BUDGET) out[k] = BUDGET[k];
    return out;
  }

  // Optional per-phase timing (off by default; no cost when disabled).
  var PROFILE = false;
  var PROF = null;
  var nowMs = (typeof performance !== 'undefined' && performance.now)
    ? function () { return performance.now(); }
    : function () { return Date.now(); };

  // ---------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------
  function kp(p) { return p[0] + ',' + p[1] + ',' + p[2]; }
  function samePos(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; }
  function cubieAt(cube, p) {
    var arr = cube.getCubies();
    for (var i = 0; i < arr.length; i++) {
      if (samePos(arr[i].pos, p)) return arr[i];
    }
    return null;
  }
  function posCode(p) { return ((p[0] + 1) * 3 + (p[1] + 1)) * 3 + (p[2] + 1); }
  function normCode(n) {
    if (!n) return -1;
    for (var i = 0; i < 6; i++) {
      if (NORMALS[i][0] === n[0] && NORMALS[i][1] === n[1] && NORMALS[i][2] === n[2]) return i;
    }
    return -1;
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  // ---------------------------------------------------------------------
  // Fast cube helpers.  The search snapshots thousands of cube states, so
  // it uses these local operations instead of the model's string helpers
  // (identical semantics, no per-call regex/sort allocations).
  // ---------------------------------------------------------------------
  var FAST_MOVES = {};
  (function () {
    var defs = CM.moveDefs;
    var faces = ['U', 'D', 'L', 'R', 'F', 'B'];
    for (var i = 0; i < faces.length; i++) {
      var f = faces[i], def = defs[f];
      var axis = def.axis === 'x' ? 0 : (def.axis === 'y' ? 1 : 2);
      var cw = def.cw, cw2 = CM.mul3(cw, cw), cw3 = CM.mul3(cw, cw2);
      FAST_MOVES[f] = { axis: axis, layer: def.layer, rot: cw };
      FAST_MOVES[f + '2'] = { axis: axis, layer: def.layer, rot: cw2 };
      FAST_MOVES[f + "'"] = { axis: axis, layer: def.layer, rot: cw3 };
    }
  })();
  var MOVE_CACHE = {};
  function moveInfo(m) {
    var c = MOVE_CACHE[m];
    if (c === undefined) {
      var p = CM.parseMove(m);
      if (!p) throw new Error('Unknown move: ' + m);
      c = MOVE_CACHE[m] = { face: p.face, amount: p.amount, name: p.name };
    }
    return c;
  }
  function fastApplyMove(cube, name) {
    var info = FAST_MOVES[name];
    if (!info) { cube.applyMove(name); return; }
    var r = info.rot, axis = info.axis, layer = info.layer;
    var arr = cube.cubies;
    for (var i = 0; i < arr.length; i++) {
      var cu = arr[i];
      if (cu.pos[axis] !== layer) continue;
      var p = cu.pos, px = p[0], py = p[1], pz = p[2];
      p[0] = r[0] * px + r[1] * py + r[2] * pz;
      p[1] = r[3] * px + r[4] * py + r[5] * pz;
      p[2] = r[6] * px + r[7] * py + r[8] * pz;
      var o = cu.rot;
      var o0 = o[0], o1 = o[1], o2 = o[2], o3 = o[3], o4 = o[4], o5 = o[5], o6 = o[6], o7 = o[7], o8 = o[8];
      o[0] = r[0] * o0 + r[1] * o3 + r[2] * o6;
      o[1] = r[0] * o1 + r[1] * o4 + r[2] * o7;
      o[2] = r[0] * o2 + r[1] * o5 + r[2] * o8;
      o[3] = r[3] * o0 + r[4] * o3 + r[5] * o6;
      o[4] = r[3] * o1 + r[4] * o4 + r[5] * o7;
      o[5] = r[3] * o2 + r[4] * o5 + r[5] * o8;
      o[6] = r[6] * o0 + r[7] * o3 + r[8] * o6;
      o[7] = r[6] * o1 + r[7] * o4 + r[8] * o7;
      o[8] = r[6] * o2 + r[7] * o5 + r[8] * o8;
    }
  }
  function fastApplySeq(cube, seq) {
    for (var i = 0; i < seq.length; i++) fastApplyMove(cube, seq[i]);
  }
  function colorKeyOf(cu) {
    var st = cu.stickers, n = st.length;
    if (n === 2) {
      var a = st[0].color, b = st[1].color;
      return a < b ? a + b : b + a;
    }
    if (n === 3) {
      var x = st[0].color, y = st[1].color, z = st[2].color, t;
      if (x > y) { t = x; x = y; y = t; }
      if (y > z) { t = y; y = z; z = t; }
      if (x > y) { t = x; x = y; y = t; }
      return x + y + z;
    }
    var cols = [];
    for (var i = 0; i < n; i++) cols.push(st[i].color);
    return cols.sort().join('');
  }
  function ensureKeys(cube) {
    var arr = cube.cubies;
    for (var i = 0; i < arr.length; i++) if (arr[i].ck === undefined) arr[i].ck = colorKeyOf(arr[i]);
    return cube;
  }
  function fastClone(cube) {
    // Stickers (local direction + colour) never change during a solve, so
    // clones share them; only pos/rot are copied.
    var c = Object.create(CM.prototype);
    var src = cube.cubies, out = new Array(src.length);
    for (var i = 0; i < src.length; i++) {
      var cu = src[i];
      out[i] = { type: cu.type, pos: cu.pos.slice(), rot: cu.rot.slice(), stickers: cu.stickers, ck: cu.ck };
    }
    c.cubies = out;
    return c;
  }
  function findCubie(cube, key) {
    var arr = cube.cubies;
    for (var i = 0; i < arr.length; i++) if (arr[i].ck === key) return arr[i];
    return null;
  }
  function colorAtN(cu, n) {
    var st = cu.stickers, r = cu.rot;
    for (var i = 0; i < st.length; i++) {
      var l = st[i].local;
      if (r[0] * l[0] + r[1] * l[1] + r[2] * l[2] === n[0] &&
          r[3] * l[0] + r[4] * l[1] + r[5] * l[2] === n[1] &&
          r[6] * l[0] + r[7] * l[1] + r[8] * l[2] === n[2]) return st[i].color;
    }
    return null;
  }
  function colorNormalFast(cu, color) {
    if (!cu) return null;
    var st = cu.stickers, r = cu.rot;
    for (var i = 0; i < st.length; i++) {
      if (st[i].color !== color) continue;
      var l = st[i].local;
      return [
        r[0] * l[0] + r[1] * l[1] + r[2] * l[2],
        r[3] * l[0] + r[4] * l[1] + r[5] * l[2],
        r[6] * l[0] + r[7] * l[1] + r[8] * l[2]
      ];
    }
    return null;
  }

  function record(cube, moves, stage, formula, steps, caseName, slotName) {
    var norm = new Array(moves.length);
    for (var i = 0; i < moves.length; i++) {
      var mv = moveInfo(moves[i]);
      norm[i] = mv.name;
      fastApplyMove(cube, mv.name);
      var st = {
        move: mv.name,
        stage: stage,
        formula: formula,
        case: caseName || ''
      };
      // Teaching hint: which F2L slot this step works on (additive metadata,
      // does not affect the solve).  Mapped to the public frame on output.
      if (slotName) st.slot = slotName;
      steps.push(st);
    }
    return norm;
  }

  // ---------------------------------------------------------------------
  // F2L
  // ---------------------------------------------------------------------
  var SLOTS = [
    {
      name: 'FR', corner: ['D', 'R', 'F'], cornerHome: [1, -1, 1],
      edge: ['F', 'R'], edgeHome: [1, 0, 1],
      faces: [{ n: N.F, c: 'F' }, { n: N.R, c: 'R' }],
      eject: ['R', 'U', "R'"]
    },
    {
      name: 'BR', corner: ['D', 'B', 'R'], cornerHome: [1, -1, -1],
      edge: ['B', 'R'], edgeHome: [1, 0, -1],
      faces: [{ n: N.B, c: 'B' }, { n: N.R, c: 'R' }],
      eject: ["R'", "U'", 'R']
    },
    {
      name: 'BL', corner: ['D', 'L', 'B'], cornerHome: [-1, -1, -1],
      edge: ['B', 'L'], edgeHome: [-1, 0, -1],
      faces: [{ n: N.B, c: 'B' }, { n: N.L, c: 'L' }],
      eject: ['L', 'U', "L'"]
    },
    {
      name: 'FL', corner: ['D', 'F', 'L'], cornerHome: [-1, -1, 1],
      edge: ['F', 'L'], edgeHome: [-1, 0, 1],
      faces: [{ n: N.F, c: 'F' }, { n: N.L, c: 'L' }],
      eject: ["L'", "U'", 'L']
    }
  ];
  (function () {
    for (var i = 0; i < SLOTS.length; i++) {
      var sl = SLOTS[i];
      sl.cornerKey = sl.corner.slice().sort().join('');
      sl.edgeKey = sl.edge.slice().sort().join('');
    }
  })();

  function slotSolved(cube, s) {
    var cu = findCubie(cube, s.cornerKey);
    if (!cu || !samePos(cu.pos, s.cornerHome)) return false;
    if (colorAtN(cu, N.D) !== 'D') return false;
    var e = findCubie(cube, s.edgeKey);
    if (!e || !samePos(e.pos, s.edgeHome)) return false;
    if (colorAtN(e, s.faces[0].n) !== s.faces[0].c) return false;
    if (colorAtN(e, s.faces[1].n) !== s.faces[1].c) return false;
    return true;
  }
  function allSlotsSolved(cube) {
    for (var i = 0; i < 4; i++) if (!slotSolved(cube, SLOTS[i])) return false;
    return true;
  }
  function otherSlotsSolved(cube, skip) {
    for (var i = 0; i < 4; i++) if (i !== skip && !slotSolved(cube, SLOTS[i])) return false;
    return true;
  }
  function pairCode(cube, s) {
    var cu = findCubie(cube, s.cornerKey);
    var e = findCubie(cube, s.edgeKey);
    if (!cu || !e) return -1;
    var cd = colorNormalFast(cu, 'D');
    var en = colorNormalFast(e, s.edge[0]);
    if (!cd || !en) return -1;
    var cn = normCode(cd), xn = normCode(en);
    if (cn < 0 || xn < 0) return -1;
    return ((posCode(cu.pos) * 6 + cn) * 27 + posCode(e.pos)) * 6 + xn;
  }

  function ejectSlotFor(cube, targetSlot) {
    var corner = findCubie(cube, targetSlot.cornerKey);
    var edge = findCubie(cube, targetSlot.edgeKey);
    if (corner && corner.pos[1] === -1 && !samePos(corner.pos, targetSlot.cornerHome)) {
      for (var i = 0; i < 4; i++) if (samePos(SLOTS[i].cornerHome, corner.pos)) return SLOTS[i];
    }
    if (edge && edge.pos[1] === 0 && !samePos(edge.pos, targetSlot.edgeHome)) {
      for (var j = 0; j < 4; j++) if (samePos(SLOTS[j].edgeHome, edge.pos)) return SLOTS[j];
    }
    if ((corner && samePos(corner.pos, targetSlot.cornerHome)) ||
        (edge && samePos(edge.pos, targetSlot.edgeHome))) return targetSlot;
    return null;
  }

  function solveF2LOrder(cube, order, steps) {
    var solvedOrder = [];
    for (var oi = 0; oi < 4; oi++) {
      var si = order[oi];
      var stage = STAGE.F2L[oi];
      var s = SLOTS[si];
      var done = false;
      var guard = {};
      for (var attempt = 0; attempt < 16; attempt++) {
        if (slotSolved(cube, s)) { done = true; break; }
        var code = pairCode(cube, s);
        var entry = code >= 0 ? SLOT_DATA.tables[si][String(code)] : null;
        if (entry) {
          var pre = SOL_PRE[entry[0]];
          var alg = SLOT_DATA.slotAlgs[si][entry[1]];
          var caseNo = entry[2];
          var seq = pre.concat(alg);
          var trial = fastClone(cube);
          record(trial, seq, stage, 'F2L-' + pad2(caseNo) + ' (' + seq.join(' ') + ')', [], 'F2L-' + pad2(caseNo), s.name);
          if (slotSolved(trial, s)) {
            var keep = true;
            for (var ki = 0; ki < solvedOrder.length; ki++) if (!slotSolved(trial, SLOTS[solvedOrder[ki]])) keep = false;
            if (!keep) return { ok: false, reason: 'F2L-' + (oi + 1) + ' \u7834\u574f\u4e86\u5df2\u5b8c\u6210\u7684\u69fd\u4f4d' };
            record(cube, seq, stage, 'F2L-' + pad2(caseNo) + ' (' + seq.join(' ') + ')', steps, 'F2L-' + pad2(caseNo), s.name);
            done = true;
            break;
          }
          return { ok: false, reason: 'F2L case ' + caseNo + ' \u516c\u5f0f\u672a\u89e3\u51fa\u69fd\u4f4d ' + s.name };
        }
        var ej = ejectSlotFor(cube, s);
        if (!ej) return { ok: false, reason: 'F2L \u65e0\u6cd5\u8bc6\u522b (' + s.name + ', code=' + code + ')' };
        var guardKey = String(code) + '/' + ej.name;
        if (guard[guardKey]) {
          if (ej !== s) ej = s;
          else return { ok: false, reason: 'F2L \u53d6\u51fa\u5faa\u73af (' + s.name + ')' };
        }
        guard[guardKey] = true;
        record(cube, ej.eject, stage, 'F2L \u53d6\u51fa(' + ej.name + ') ' + ej.eject.join(' '), steps, 'F2L \u53d6\u51fa', s.name);
      }
      if (!done) return { ok: false, reason: 'F2L-' + (oi + 1) + ' \u672a\u5b8c\u6210' };
      solvedOrder.push(si);
    }
    if (!allSlotsSolved(cube)) return { ok: false, reason: 'F2L \u56db\u7ec4\u672a\u5168\u90e8\u5b8c\u6210' };
    return { ok: true };
  }

  var F2L_ORDERS = null;
  function getF2LOrders() {
    if (F2L_ORDERS) return F2L_ORDERS;
    var out = [];
    function permute(a, k) {
      if (k === 4) { out.push(a.slice()); return; }
      for (var i = k; i < 4; i++) {
        var tmp = a[k]; a[k] = a[i]; a[i] = tmp;
        permute(a, k + 1);
        tmp = a[k]; a[k] = a[i]; a[i] = tmp;
      }
    }
    permute([0, 1, 2, 3], 0);
    F2L_ORDERS = out;
    return out;
  }

  // Every successful F2L order, cheapest first.  The caller picks by
  // F2L + last-layer total: a slightly longer F2L that leaves a much easier
  // OLL/PLL wins on the total move count (measured: see .bench_moves.js).
  function f2lCandidates(cube) {
    var orders = getF2LOrders();
    var all = [], lastFail = null;
    for (var oi = 0; oi < orders.length; oi++) {
      var cc = fastClone(cube);
      var ss = [];
      var res = solveF2LOrder(cc, orders[oi], ss);
      if (!res.ok) { lastFail = res; continue; }
      if (!allSlotsSolved(cc)) continue;
      all.push({ steps: ss, cube: cc, moves: ss.map(function (s) { return s.move; }).join(' ') });
    }
    if (!all.length) return { ok: false, reason: (lastFail && lastFail.reason) || 'F2L \\u65e0\\u89e3' };
    all.sort(function (x, y) { return x.steps.length - y.steps.length; });
    // Keep one candidate per distinct last-layer state (different F2L path,
    // same OLL/PLL case is worthless) and only states whose F2L is not much
    // worse than the shortest one.
    var keep = [], seen = {}, bestLen = all[0].steps.length;
    for (var i = 0; i < all.length && keep.length < BUDGET.f2lKeep; i++) {
      if (all[i].steps.length > bestLen + BUDGET.f2lWindow) break;
      var sig = llKeyOf(all[i].cube, 'oll') + '/' + llKeyOf(all[i].cube, 'pll');
      if (seen[sig]) continue;
      seen[sig] = 1;
      keep.push(all[i]);
    }
    return { ok: true, cands: keep };
  }

  // OLL / PLL key extraction
  // ---------------------------------------------------------------------
  var U_EDGE_POS = [[0, 1, 1], [1, 1, 0], [0, 1, -1], [-1, 1, 0]];
  var U_CORNER_POS = [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1]];
  var U_CORNER_SIDES = [
    [N.R, N.F], [N.L, N.F], [N.L, N.B], [N.R, N.B]
  ];
  var U_CORNER_SETS = [
    ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R']
  ];
  var U_EDGE_SETS = [
    ['U', 'F'], ['U', 'R'], ['U', 'B'], ['U', 'L']
  ];

  var CORNER_SET_ORI = {}, EDGE_SET_ORI = {};
  (function () {
    for (var i = 0; i < U_CORNER_SETS.length; i++) CORNER_SET_ORI[U_CORNER_SETS[i].slice().sort().join('')] = i;
    for (var j = 0; j < U_EDGE_SETS.length; j++) EDGE_SET_ORI[U_EDGE_SETS[j].slice().sort().join('')] = j;
  })();
  function edgeMask(cube) {
    var m = 0;
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_EDGE_POS[i]);
      if (cu && colorAtN(cu, N.U) === 'U') m |= (1 << i);
    }
    return m;
  }
  function edgeMaskKey(cube) {
    var s = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_EDGE_POS[i]);
      s += (cu && colorAtN(cu, N.U) === 'U') ? '1' : '0';
    }
    return s;
  }
  function cornerKey(cube) {
    var out = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_CORNER_POS[i]);
      if (!cu) return null;
      if (colorAtN(cu, N.U) === 'U') out += '0';
      else if (colorAtN(cu, U_CORNER_SIDES[i][0]) === 'U') out += '1';
      else if (colorAtN(cu, U_CORNER_SIDES[i][1]) === 'U') out += '2';
      else return null;
    }
    return out;
  }
  function cornerPerm(cube) {
    var out = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_CORNER_POS[i]);
      if (!cu) return null;
      var idx = CORNER_SET_ORI[cu.ck];
      if (idx === undefined) return null;
      out += idx;
    }
    return out;
  }
  function edgePerm(cube) {
    var out = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_EDGE_POS[i]);
      if (!cu) return null;
      var idx = EDGE_SET_ORI[cu.ck];
      if (idx === undefined) return null;
      out += idx;
    }
    return out;
  }

  function countBits(m) {
    var n = 0;
    while (m) { n += m & 1; m >>= 1; }
    return n;
  }
  function eoCaseName(m) {
    var n = countBits(m);
    if (n === 4) return '\u5341\u5b57\u5b8c\u6210';
    if (n === 0) return '\u70b9\u5f62(Dot)';
    var bits = [];
    for (var i = 0; i < 4; i++) if (m & (1 << i)) bits.push(i);
    if (bits.length === 2 && ((bits[0] + 2) % 4 === bits[1] || (bits[1] + 2) % 4 === bits[0])) return '\u7ebf\u5f62(Line)';
    return 'L\u5f62';
  }

  var CO_NAMES = {
    '0000': '\u5df2\u671d\u5411',
    '1210': 'Sune', '0212': 'Sune', '1012': 'Sune', '1202': 'Sune',
    '2021': 'Antisune', '2101': 'Antisune', '2120': 'Antisune', '0121': 'Antisune',
    '2222': 'H', '1111': 'H',
    '2112': 'Pi', '1122': 'Pi', '1221': 'Pi', '2211': 'Pi',
    '0201': 'U\u578b(\u8f66\u706f)', '2010': 'U\u578b(\u8f66\u706f)', '0102': 'U\u578b(\u8f66\u706f)', '1020': 'U\u578b(\u8f66\u706f)',
    '0110': 'T\u578b', '0022': 'T\u578b', '1001': 'T\u578b', '2200': 'T\u578b',
    '0011': 'L\u578b', '2002': 'L\u578b', '1100': 'L\u578b', '0220': 'L\u578b'
  };
  function coCaseName(k) { return CO_NAMES[k] || ('OLL\u89d2 ' + k); }

  function cycleType(p) {
    var seen = [false, false, false, false];
    var lens = [];
    for (var i = 0; i < 4; i++) {
      if (seen[i]) continue;
      var j = i, len = 0;
      while (!seen[j]) { seen[j] = true; len++; j = p[j]; }
      if (len > 1) lens.push(len);
    }
    lens.sort();
    return lens.join('+') || 'id';
  }
  function isAufOnly(p) {
    for (var sh = 1; sh < 4; sh++) {
      var ok = true;
      for (var i = 0; i < 4; i++) if (p[i] !== (i + sh) % 4) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }
  // Direction of a 3-cycle, anchored to the standard Aa / Ua algorithms:
  // 'a' = Aa/Ua, 'b' = Ab/Ub.
  function cycleSide(p) {
    for (var i = 0; i < 4; i++) {
      if (p[i] !== i) {
        var b = p[i], c = p[b];
        return c < b ? 'b' : 'a';
      }
    }
    return '';
  }
  function cpCaseName(k) {
    if (k === '0123') return '\u5df2\u5f52\u4f4d';
    var p = k.split('').map(Number);
    if (isAufOnly(p)) return '\u5df2\u5f52\u4f4d(AUF)';
    var t = cycleType(p);
    if (t === '3') return '\u4e09\u89d2\u5faa\u73af(' + (cycleSide(p) === 'a' ? 'Aa' : 'Ab') + ')';
    if (t === '4') return '\u56db\u89d2\u5faa\u73af(4-cycle)';
    if (t === '2+2') return '\u5bf9\u89d2\u53cc\u4ea4\u6362(E)';
    if (t === '2') {
      var a = -1, b = -1;
      for (var i = 0; i < 4; i++) if (p[i] !== i) { if (a < 0) a = i; else b = i; }
      var d = (b - a + 4) % 4;
      return (d === 2) ? '\u5bf9\u89d2\u4ea4\u6362(Y)' : '\u76f8\u90bb\u4ea4\u6362(T)';
    }
    return '\u89d2\u5757\u5faa\u73af';
  }
  function epCaseName(k) {
    if (k === '0123') return '\u5df2\u5f52\u4f4d';
    if (k === '2301') return 'H(\u5bf9\u68f1\u4ea4\u6362)';
    if (k === '1032' || k === '3210') return 'Z(\u90bb\u68f1\u4ea4\u6362)';
    var side = cycleSide(k.split('').map(Number));
    return 'U' + (side === 'a' ? 'a' : 'b') + '(\u4e09\u68f1\u5faa\u73af)';
  }

  // ---------------------------------------------------------------------
  // One-look OLL / PLL.
  //
  // The tables below were generated offline (tools/gen_ll_tables.js) by a
  // Dijkstra search over the legal last-layer state spaces (216 orientation
  // patterns, 288 permutations) with a pool of verified last-layer "atoms"
  // (the old 2-look algs, their inverses/U-conjugates and a set of standard
  // speedcubing algs).  Each entry is the shortest alg found *for that exact
  // case*, already including its AUF, and is re-verified at solve time before
  // it is used (a table bug can never corrupt a solve: we fall back to the
  // 2-look path instead).
  //
  // Two extra moves are saved on top of that by choosing, for every last-layer
  // step, which of the 4 AUF rotations to use (the 4 rotations lead to 4
  // different, equally valid table algs) so the AUF can merge with the move
  // that came before it.  OLL and PLL are picked jointly.
  // ---------------------------------------------------------------------
  // <<<LL1_START>>>
  var LL1 = {
    oll: {"10010000":"U L F R' F' L' R U R U' R'","10010011":"F U R' U' F' U F R F'","10010022":"U F U R U' R' F'","10010102":"R' F2 L F L' F R B U L U' L' B'","10010110":"U R U R' U R U2 R' F R U R' U' F'","10010121":"U L F R' F R F2 L'","10010201":"R' U' R U' R' U R U R B' R' B","10010212":"R L2 B' L B' L' B2 L B' R' L","10010220":"U' B U L U2 L' U' L U2 L' U' B'","10011001":"B' U' R' U R B","10011012":"R B2 L' B' L B' R'","10011020":"R U2 R' F R' F' R2 U2 R'","10011100":"B' U' R' U2 R U R' U2 R U B","10011111":"R B L' B L B' L' B L B2 R'","10011122":"U R' F R2 B' R2 F' R2 B R'","10011202":"L' B' R B' R' B2 L","10011210":"B U B' U' B' R B2 U B' U' R'","10011221":"R B' R2 F R2 B R2 F' R","10012002":"F B' U' R' U R U F' U' B","10012010":"L' U2 L2 F' L' F L' U2 L","10012021":"U R' F2 L F L' F R","10012101":"B' F2 R F' R F R2 F' R B F'","10012112":"B' R' U' R U R' U' R U B","10012120":"R U R' U R' F R F' R U2 R'","10012200":"R' U' R U' R' U2 R B' R' U' R U B","10012211":"U F R U R' U' R U R' U' F'","10012222":"L' B2 R B R' B' R B R' B L","10100000":"U' R U R' U' R' L F R F' L'","10100011":"U' R U R' U' R' F R F'","10100022":"U' F R U R' U' F'","10100102":"F R' F' U' F U R U' F'","10100110":"L U L F' L' F U' L'","10100121":"R U B U' B2 R' B U B U' B'","10100201":"B L' B' U' B U L U' B'","10100212":"U R B R' L U L' U' R B' R'","10100220":"U' L U L2 U' L' B L U L U' B'","10101001":"R' U' R' F R F' U R","10101012":"L' U' B' U B2 L B' U' B' U B","10101020":"F' L F U F' U' L' U F","10101100":"U R U R' U' R' F R F'","10101111":"R U2 R2 U' R U' R' U2 F R F'","10101122":"U F U R U' R' U R U' R' F'","10101202":"U' R B R' L U L' U' R B' R'","10101210":"U R' F R U R' F' R F U' F'","10101221":"R U R' U R U' B U' B' R'","10102002":"U L U L2 U' L' B L U L U' B'","10102010":"B' R B U B' U' R' U B","10102021":"U' L' B' L R' U' R U L' B L","10102101":"U' L F' L' U' L F L' F' U F","10102112":"R B U B' U R' U' R U' R'","10102120":"U L' B' L R' U' R U L' B L","10102200":"U B' R' U' R U B","10102211":"U' F U R U' R' U R U' R' F'","10102222":"R U2 R2 U' R2 U' R2 U2 R F U R U' R' F'","11000000":"U2 L F R' F' L' R U R U' R'","11000011":"F' U' L U F U' F' L' F","11000022":"U B' U' R' U R B","11000102":"L' U2 L F' L F L2 U2 L","11000110":"B U L U' L' B'","11000121":"L' B2 R B R' B L","11000201":"R U2 R2 F R F' R U2 R'","11000212":"U' L F2 R' F' R F' L'","11000220":"R U B' U' R' U R B R'","11001001":"U R' U' R U' R' U2 R F R U R' U' F'","11001012":"U' R' F' L F' L' F2 R","11001020":"R U2 R' U' R U' R' B' U' R' U R B","11001100":"B U L U2 L' U' L U2 L' U' B'","11001111":"L' B' R B' R' B R B' R' B2 L","11001122":"U' L F' L2 B L2 F L2 B' L","11001202":"L' U' L U' L F' L' F L' U2 L","11001210":"B F2 L' F L' F' L2 F L' B' F","11001221":"B L U L' U' L U L' U' B'","11002002":"U B' U' R' U2 R U R' U2 R U B","11002010":"L U L' U L U' L' U' L' B L B'","11002021":"L' R2 B R' B R B2 R' B L R'","11002101":"B' U' B U B L' B2 U' B U L","11002112":"L' B L2 F' L2 B' L2 F L'","11002120":"R B L' B L B2 R'","11002200":"L U L' U L U2 L' B L U L' U' B'","11002211":"U' F' L' U' L U L' U' L U F","11002222":"R B2 L' B' L B L' B' L B' R'","11110011":"B' R' F R B R' F' R","11110022":"R2 D' R U2 R' D R U2 R","11110102":"U2 F R' F' L F R F' L'","11110110":"U R2 D' R U2 R' D R U2 R","11110121":"B U B' U B U2 B'","11110201":"F R' F' L F R F' L'","11110212":"L' U' L U' L' U2 L","11110220":"L F R' F' L' F R F'","11111001":"U R2 D R' U2 R D' R' U2 R'","11111012":"B' U' B U' B' U2 B","11111020":"R' U2 R' D' R U2 R' D R2","11111100":"U2 B' R' F R B R' F' R","11111111":"R U R' U R U' R' U R U2 R'","11111122":"U L U2 L2 U' L2 U' L2 U2 L","11111202":"B U2 B' U' B U' B'","11111210":"R U2 R' U' R U' R'","11111221":"L U2 L2 U' L2 U' L2 U2 L","11112002":"R' F' L F R F' L' F","11112010":"F' L F R' F' L' F R","11112021":"R U R' U R U2 R'","11112101":"L' U2 L U L' U L","11112112":"R' U2 R2 U R2 U R2 U2 R'","11112120":"B' U2 B U B' U B","11112200":"R2 D R' U2 R D' R' U2 R'","11112211":"U R U2 R2 U' R2 U' R2 U2 R","11112222":"R U2 R' U' R U R' U' R U' R'","00000000":"R L' B R B R' B' R2 L2 F R F' L'","00000011":"U2 L' R B R B R' B' L R2 F R F'","00000022":"F R B' R' B F' U2 R B' R' B2 U2 B'","00000102":"R U R' U R' F R F' U2 R' F R F'","00000110":"L' B2 R B R' B L U' F U R U' R' F'","00000121":"R B L' B L B2 R' F' U' L' U L F","00000201":"F R' F' R2 L' B R B' R' B' R' L","00000212":"L' U' B' U B L U R' F' U' F U R","00000220":"U' L' R B R B R' B' L R2 F R F'","00001001":"R B2 L' B' L B' R' U F' U' L' U L F","00001012":"L' B' R B' R' B2 L F U R U' R' F'","00001020":"L' U' L U' L F' L' F U2 L F' L' F","00001100":"L' R B R B R' B' L R2 F R F'","00001111":"R U2 R2 F R F' U2 R' F R F'","00001122":"U F R' F' R U2 F R' F' R2 U2 R'","00001202":"L U F U' F' L' U R B U B' U' R'","00001210":"B' R' U' R U B U' F U R U' R' F'","00001221":"F R' F' R U2 F R' F' R2 U2 R'","00002002":"U L' R B R B R' B' L R2 F R F'","00002010":"F' L F L2 R B' L' B L B L R'","00002021":"R U B U' B' R' U' L F U F' U' L'","00002101":"B' U' R' U R B U' B L U L' U' B'","00002112":"F' L F L' U2 F' L F L2 U2 L","00002120":"R' U' F' U F R U' L' B' U' B U L","00002200":"F R' F' R U2 F R' F' R U' R U' R'","00002211":"U' F R' F' R U2 F R' F' R2 U2 R'","00002222":"U R U2 R2 F R F' U2 R' F R F'","00110000":"L F R' F' L' R U R U' R'","00110011":"U2 B U L U2 L' U' L U2 L' U' B'","00110022":"F U R U' R' F' R' U2 R U R' U R","00110102":"U' L' U2 L2 F' L' F L' U2 L","00110110":"R' U2 R U R' U R U' B L U L' U' B'","00110121":"F U F' R' F R U' R' F' R","00110201":"F R' F' R U R U' R'","00110212":"U F' U' F L F' L' U L F L'","00110220":"U' B' U' R' U2 R U R' U2 R U B","00111001":"F U R U' R' F'","00111012":"U' R L2 B' L B' L' B2 L B' R' L","00111020":"R U R' U R U' R' U' R' F R F'","00111100":"B' U' R U B U' B' R' B","00111111":"R' F' L F' L' F L F' L' F2 R","00111122":"U F' L' U' L U L' U' L U F","00111202":"U L F2 R' F' R F' L'","00111210":"U R' F' L F' L' F2 R","00111221":"R' F R2 B' R2 F' R2 B R'","00112002":"L U F' U' L' U L F L'","00112010":"B' U' B U' B' U2 B F R U R' U' F'","00112021":"L F R' F R F2 L'","00112101":"R' F2 L F L' F R","00112112":"F R U R' U' R U R' U' F'","00112120":"U' B' F2 R F' R F R2 F' R B F'","00112200":"U F' U' L' U L F","00112211":"U L F' L2 B L2 F L2 B' L","00112222":"L F2 R' F' R F R' F' R F' L'","01010000":"R U R' U' R' L F R F' L'","01010011":"U2 L U L2 U' L' B L U L U' B'","01010022":"U' L U L F' L' F U' L'","01010102":"R' F R U R' U' F' U R","01010110":"F R U R' U' F'","01010121":"L' B' L R' U' R U L' B L","01010201":"B U' F' U L U L' U' B' F","01010212":"R' F R U R' F' R F U' F'","01010220":"R U R' U' R' F R F'","01011001":"B L U L' U' B'","01011012":"R B R' L U L' U' R B' R'","01011020":"L F' L' U' L U F U' L'","01011100":"L U L2 U' L' B L U L U' B'","01011111":"L F L' U R U' R' U R U' R' L F' L'","01011122":"U R U R' U R U' B U' B' R'","01011202":"U2 R' F R U R' F' R F U' F'","01011210":"L F L' R U R' U' L F' L'","01011221":"F U R U' R' U R U' R' F'","01012002":"L' U' L U L F' L' F","01012010":"R B' R' U' R U B U' R'","01012021":"L F' L' U' L F L' F' U F","01012101":"R' F' R L' U' L U R' F R","01012112":"F' U' L' U L U' L' U L F","01012120":"U2 L F' L' U' L F L' F' U F","01012200":"U L U L F' L' F U' L'","01012211":"U' R U R' U R U' B U' B' R'","01012222":"U' R U2 R2 U' R U' R' U2 F R F'","01100000":"R' F' L F R L' U' L' U L","01100011":"U2 B' U' R' U2 R U R' U2 R U B","01100022":"F' U' L' U L F L U2 L' U' L U' L'","01100102":"L' U' L U' L' U L U L F' L' F","01100110":"F' U' L' U L F","01100121":"U2 B' F2 R F' R F R2 F' R B F'","01100201":"L' B2 R B R' B L F U R U' R' F'","01100212":"R' F' L F' L' F2 R","01100220":"R' U' F U R U' R' F' R","01101001":"L F2 R' F' R F' L2 U2 L U L' U L","01101012":"F' U' F L F' L' U L F L'","01101020":"U2 L' U2 L2 F' L' F L' U2 L","01101100":"B U L' U' B' U B L B'","01101111":"L F R' F R F' R' F R F2 L'","01101122":"U' F R U R' U' R U R' U' F'","01101202":"U2 R L2 B' L B' L' B2 L B' R' L","01101210":"L F2 R' F' R F' L'","01101221":"F' L' U' L U L' U' L U F","01102002":"U B U L U2 L' U' L U2 L' U' B'","01102010":"F' L F L' U' L' U L","01102021":"U' F U F' R' F R U' R' F' R","01102101":"U' L F R' F R F2 L'","01102112":"L F' L2 B L2 F L2 B' L","01102120":"U' R' F2 L F L' F R","01102200":"U' F U R U' R' F'","01102211":"U' R' F R2 B' R2 F' R2 B R'","01102222":"R' F2 L F L' F' L F L' F R"},
    pll: {"10230132":"U' R2 F R U R U' R' F' R U2 R' U2 R U2","10230213":"U2 L U2 L' U2 L F' L' U' L U L F L2 U'","10230321":"U' R' U' R U' R' U R U R2 F' R U R U' R' F U R U","10231023":"U' L' R' U2 R U R' U2 L U' R U2","10231230":"R' F R' B2 R F' R' B2 R2 U'","10231302":"U' D' R U R' D U' R2 U' R U' R' U R' U R2 U","10232031":"U' R2 U' R U' R U R' U R2 U D' R U' R' D U","10232103":"U' F R U' R' U R U R2 F' R U R U' R' U","10232310":"U' R2 U R' U R' U' R U' R2 U' D R' U R D' U","10233012":"U R2 B2 R F R' B2 R F' R","10233120":"U' B U' F U2 B' U B U2 B' F' U2","10233201":"U' D R' U' R D' U R2 U R' U R U' R U' R2 U","10320123":"R B L B' R' B L' B' R B L' B' R' B L B'","10320231":"U L2 D L2 U' L2 D' U L' D L' D' L U' L' U L' U2","10320312":"U' R2 D' R2 U R2 D U' R D' R D R' U R U' R U2","10321032":"U' R' U L' U2 R U' L R' U L' U2 R U' L U'","10321203":"F U F' R2 F U' F' U' R2 U R2 U R2 U'","10321320":"R2 D' R2 U R2 D U' R D' R D R' U R U' R U'","10322013":"U R2 U' R2 U' R2 U F U F' R2 F U' F'","10322130":"U2 R2 U' R2 U' R2 U F U F' R2 F U' F' U","10322301":"U' R B L B' R' B L' B' R B L' B' R' B L B' U'","10323021":"L2 D L2 U' L2 D' U L' D L' D' L U' L' U L' U","10323102":"U' R2 U' R2 U' R2 U F U F' R2 F U' F' U2","10323210":"L U' L F' L' F L' U L F U' F' L' U' L U L' U","12030123":"U2 R' F R' B2 R F' R' B2 R2 U2","12030231":"U R2 U' R U' R U R' U R2 U D' R U' R' D","12030312":"R' U2 R U2 R' F R U R' U' R' F' R2","12031032":"U F R U' R' U R U R2 F' R U R U' R'","12031203":"U D R' U' R D' U R2 U R' U R U' R U' R2","12031320":"U D' R U R' D U' R2 U' R U' R' U R' U R2","12032013":"L U2 L' U2 L F' L' U' L U L F L2 U2","12032130":"U R2 U R' U R' U' R U' R2 U' D R' U R D'","12032301":"U2 L F' L B2 L' F L B2 L2","12033021":"R' U L' U2 R U' R' U2 R L","12033102":"F B U2 B' U' B U2 F' U B'","12033210":"B' U' B U' B' U B U B2 R' B U B U' B' R U B U","12300132":"B U' B U B U B U' B' U' B2 U","12300213":"R U' R U R U R U' R' U' R2 U","12300321":"R L' B2 R2 L2 F2 R L' U' R2 L2 D' R2 L2 U'","12301023":"F U' F U F U F U' F' U' F2 U","12301230":"R2 U2 R U2 R2 U2 R2 U2 R U2 R2 U","12301302":"B2 U B U B' U' B' U' B' U B' U","12302031":"F2 U F U F' U' F' U' F' U F' U","12302103":"L' R B2 L2 R2 F2 L' R U L2 R2 D L2 R2 U'","12302310":"R2 U R U R' U' R' U' R' U R' U","12303012":"U","12303120":"R2 U' R' U' R U R U R U' R U","12303201":"R' U R' U' R' U' R' U R U R2 U","13020132":"R2 U' R U' R U R' U R2 U D' R U' R' D U2","13020213":"D R' U' R D' U R2 U R' U R U' R U' R2 U2","13020321":"R' U' R U' R' U R U R2 F' R U R U' R' F U R U2","13021023":"D' R U R' D U' R2 U' R U' R' U R' U R2 U2","13021230":"U2 R2 B2 R F R' B2 R F' R U","13021302":"R2 F R U R U' R' F' R U2 R' U2 R U'","13022031":"L' R' U2 R U R' U2 L U' R U'","13022103":"F R U' R' U R U R2 F' R U R U' R' U2","13022310":"U' L U2 L' U2 L F' L' U' L U L F L2","13023012":"U R' F R' B2 R F' R' B2 R2","13023120":"R2 U R' U R' U' R U' R2 U' D R' U R D' U2","13023201":"B U' F U2 B' U B U2 B' F' U'","13200123":"U' R' F R' B2 R F' R' B2 R2 U","13200231":"D L' U' L U D' L2 U L' U L U' L U' L2 U","13200312":"L2 F' L' U' L' U L F L' U2 L U2 L'","13201032":"U B' U' B U' B' U B U B2 R' B U B U' B' R U B","13201203":"D' L U L' U' D L2 U' L U' L' U L' U L2 U","13201320":"L2 U L' U L' U' L U' L2 D U' L' U L D' U","13202013":"B' U F' U2 B U' B' U2 B F","13202130":"L2 U' L U' L U L' U L2 D' U L U' L' D U","13202301":"R2 B2 R F R' B2 R F' R U2","13203021":"U2 B U' F U2 B' U B U2 B' F'","13203102":"U2 R2 F R U R U' R' F' R U2 R' U2 R","13203210":"F' L' U L U' L' U' L2 F L' U' L' U L U","20130123":"U2 R2 B2 R F R' B2 R F' R U2","20130231":"R2 F R U R U' R' F' R U2 R' U2 R","20130312":"D' R U R' D U' R2 U' R U' R' U R' U R2 U'","20131032":"F R U' R' U R U R2 F' R U R U' R' U'","20131203":"U2 L2 F' L' U' L' U L F L' U2 L U2 L'","20131320":"L' R' U2 R U R' U2 L U' R","20132013":"R2 U R' U R' U' R U' R2 U' D R' U R D' U'","20132130":"B U' F U2 B' U B U2 B' F'","20132301":"L2 B2 L' F' L B2 L' F L' U2","20133021":"R2 U' R U' R U R' U R2 U D' R U' R' D U'","20133102":"D R' U' R D' U R2 U R' U R U' R U' R2 U'","20133210":"R' U' R U' R' U R U R2 F' R U R U' R' F U R U'","20310132":"D' L U L' U' D L2 U' L U' L' U L' U L2 U2","20310213":"L2 U L' U L' U' L U' L2 D U' L' U L D' U2","20310321":"U2 R' U' R U' R' U R U R2 F' R U R U' R' F U R","20311023":"L2 U' L U' L U L' U L2 D' U L U' L' D U2","20311230":"R2 B2 R F R' B2 R F' R U'","20311302":"B' U F' U2 B U' B' U2 B F U","20312031":"U R' U2 R U2 R' F R U R' U' R' F' R2","20312103":"F' L' U L U' L' U' L2 F L' U' L' U L U2","20312310":"U F B U2 B' U' B U2 F' U B'","20313012":"U' R' F R' B2 R F' R' B2 R2 U2","20313120":"D L' U' L U D' L2 U L' U L U' L U' L2 U2","20313201":"L2 F' L' U' L' U L F L' U2 L U2 L' U","21030132":"F U F' R2 F U' F' U' R2 U R2 U R2","21030213":"R2 D' R2 U R2 D U' R D' R D R' U R U' R","21030321":"U' R' U L' U2 R U' L R' U L' U2 R U' L","21031023":"U2 R2 U' R2 U' R2 U F U F' R2 F U' F' U2","21031230":"U' R B L B' R' B L' B' R B L' B' R' B L B'","21031302":"U R2 U' R2 U' R2 U F U F' R2 F U' F' U","21032031":"U' R2 U' R2 U' R2 U F U F' R2 F U' F' U'","21032103":"L U' L F' L' F L' U L F U' F' L' U' L U L' U2","21032310":"L2 D L2 U' L2 D' U L' D L' D' L U' L' U L' U2","21033012":"R B L B' R' B L' B' R B L' B' R' B L B' U","21033120":"U2 R2 D' R2 U R2 D U' R D' R D R' U R U' R U2","21033201":"U2 L2 D L2 U' L2 D' U L' D L' D' L U' L' U L'","21300123":"R' F R' B2 R F' R' B2 R2","21300231":"U D' L U L' U' D L2 U' L U' L' U L' U L2","21300312":"U2 F' B' U2 B U B' U2 F U' B","21301032":"U F' L' U L U' L' U' L2 F L' U' L' U L","21301203":"U L2 U L' U L' U' L U' L2 D U' L' U L D'","21301320":"U L2 U' L U' L U L' U L2 D' U L U' L' D","21302013":"U' B U' F U2 B' U B U2 B' F' U'","21302130":"U D L' U' L U D' L2 U L' U L U' L U' L2","21302301":"L F' L B2 L' F L B2 L2 U2","21303021":"U' R2 F R U R U' R' F' R U2 R' U2 R U'","21303102":"U2 L U2 L' U2 L F' L' U' L U L F L2","21303210":"U' R' U' R U' R' U R U R2 F' R U R U' R' F U R U2","23010123":"R2 U2 R U2 R2 U2 R2 U2 R U2 R2 U2","23010231":"B2 U B U B' U' B' U' B' U B' U2","23010312":"F U' F U F U F U' F' U' F2 U2","23011032":"L' R B2 L2 R2 F2 L' R U L2 R2 D L2 R2","23011203":"R2 U R U R' U' R' U' R' U R' U2","23011320":"F2 U F U F' U' F' U' F' U F' U2","23012013":"R2 U' R' U' R U R U R U' R U2","23012130":"R' U R' U' R' U' R' U R U R2 U2","23012301":"U2","23013021":"B U' B U B U B U' B' U' B2 U2","23013102":"R U' R U R U R U' R' U' R2 U2","23013210":"R L' B2 R2 L2 F2 R L' U' R2 L2 D' R2 L2","23100132":"U D R' U' R D' U R2 U R' U R U' R U' R2 U","23100213":"U D' R U R' D U' R2 U' R U' R' U R' U R2 U","23100321":"U F R U' R' U R U R2 F' R U R U' R' U","23101023":"U R2 U R' U R' U' R U' R2 U' D R' U R D' U","23101230":"U' R2 B2 R F R' B2 R F' R","23101302":"L U2 L' U2 L F' L' U' L U L F L2 U'","23102031":"F B U2 B' U' B U2 F' U B' U","23102103":"B' U' B U' B' U B U B2 R' B U B U' B' R U B U2","23102310":"R' U L' U2 R U' R' U2 R L U","23103012":"U L2 B2 L' F' L B2 L' F L'","23103120":"U R2 U' R U' R U R' U R2 U D' R U' R' D U","23103201":"R' U2 R U2 R' F R U R' U' R' F' R2 U","30120132":"R2 U R U R' U' R' U' R' U R' U'","30120213":"F2 U F U F' U' F' U' F' U F' U'","30120321":"L' R B2 L2 R2 F2 L' R U L2 R2 D L2 R2 U","30121023":"R' U R' U' R' U' R' U R U R2 U'","30121230":"U'","30121302":"R2 U' R' U' R U R U R U' R U'","30122031":"R U' R U R U R U' R' U' R2 U'","30122103":"R L' B2 R2 L2 F2 R L' U' R2 L2 D' R2 L2 U","30122310":"B U' B U B U B U' B' U' B2 U'","30123012":"R2 U2 R U2 R2 U2 R2 U2 R U2 R2 U'","30123120":"B2 U B U B' U' B' U' B' U B' U'","30123201":"F U' F U F U F U' F' U' F2 U'","30210123":"U' R2 B2 R F R' B2 R F' R U","30210231":"L U2 L' U2 L F' L' U' L U L F L2","30210312":"U' L2 U L' U L' U' L U' L2 D U' L' U L D'","30211032":"B' U' B U' B' U B U B2 R' B U B U' B' R U B U'","30211203":"F' B' U2 B U B' U2 F U' B","30211320":"F B U2 B' U' B U2 F' U B' U2","30212013":"U' L2 U' L U' L U L' U L2 D' U L U' L' D","30212130":"R' U2 R U2 R' F R U R' U' R' F' R2 U2","30212301":"U2 R' F R' B2 R F' R' B2 R2","30213021":"U' D L' U' L U D' L2 U L' U L U' L U' L2","30213102":"U' D' L U L' U' D L2 U' L U' L' U L' U L2","30213210":"U' F' L' U L U' L' U' L2 F L' U' L' U L","31020123":"R2 B2 R F R' B2 R F' R","31020231":"B' U F' U2 B U' B' U2 B F U2","31020312":"L2 U' L U' L U L' U L2 D' U L U' L' D U'","31021032":"F' L' U L U' L' U' L2 F L' U' L' U L U'","31021203":"U2 B U' F U2 B' U B U2 B' F' U2","31021320":"U2 R2 F R U R U' R' F' R U2 R' U2 R U2","31022013":"D L' U' L U D' L2 U L' U L U' L U' L2 U'","31022130":"L2 F' L' U' L' U L F L' U2 L U2 L' U2","31022301":"U2 L2 B2 L' F' L B2 L' F L'","31023021":"D' L U L' U' D L2 U' L U' L' U L' U L2 U'","31023102":"L2 U L' U L' U' L U' L2 D U' L' U L D' U'","31023210":"U2 R' U' R U' R' U R U R2 F' R U R U' R' F U R U","31200132":"U' L U2 L' U2 L F' L' U' L U L F L2 U2","31200213":"L' R' U2 R U R' U2 L U' R U","31200321":"F R U' R' U R U R2 F' R U R U' R'","31201023":"B U' F U2 B' U B U2 B' F' U","31201230":"L2 B2 L' F' L B2 L' F L' U'","31201302":"R2 U R' U R' U' R U' R2 U' D R' U R D'","31202031":"D R' U' R D' U R2 U R' U R U' R U' R2","31202103":"R' U' R U' R' U R U R2 F' R U R U' R' F U R","31202310":"R2 U' R U' R U R' U R2 U D' R U' R' D","31203012":"U L F' L B2 L' F L B2 L2","31203120":"R2 F R U R U' R' F' R U2 R' U2 R U","31203201":"D' R U R' D U' R2 U' R U' R' U R' U R2","32010132":"U L2 U L' U L' U' L U' L2 D U' L' U L D' U","32010213":"U L2 U' L U' L U L' U L2 D' U L U' L' D U","32010321":"U F' L' U L U' L' U' L2 F L' U' L' U L U","32011023":"U D L' U' L U D' L2 U L' U L U' L U' L2 U","32011230":"L F' L B2 L' F L B2 L2 U'","32011302":"U' B U' F U2 B' U B U2 B' F'","32012031":"U L2 F' L' U' L' U L F L' U2 L U2 L'","32012103":"U2 B' U' B U' B' U B U B2 R' B U B U' B' R U B","32012310":"U' R2 F R U R U' R' F' R U2 R' U2 R","32013012":"R' F R' B2 R F' R' B2 R2 U","32013120":"U D' L U L' U' D L2 U' L U' L' U L' U L2 U","32013201":"U B' U F' U2 B U' B' U2 B F","32100123":"R' F R' B2 R F' R' B2 R2 L2 B2 L' F' L B2 L' F L'","32100231":"U R2 U' R2 U' R2 U F U F' R2 F U' F' U2","32100312":"U2 R2 U' R2 U' R2 U F U F' R2 F U' F' U'","32101032":"L U' L F' L' F L' U L F U' F' L' U' L U L' U'","32101203":"L2 D L2 U' L2 D' U L' D L' D' L U' L' U L' U'","32101320":"U' R2 U' R2 U' R2 U F U F' R2 F U' F'","32102013":"U L2 D L2 U' L2 D' U L' D L' D' L U' L' U L'","32102130":"U' R2 D' R2 U R2 D U' R D' R D R' U R U' R","32102301":"R B L B' R' B L' B' R B L' B' R' B L B' U2","32103021":"F U F' R2 F U' F' U' R2 U R2 U R2 U","32103102":"R2 D' R2 U R2 D U' R D' R D R' U R U' R U","32103210":"U' R' U L' U2 R U' L R' U L' U2 R U' L U","01230231":"R2 U' R' U' R U R U R U' R","01230312":"R' U R' U' R' U' R' U R U R2","01231032":"R L' B2 R2 L2 F2 R L' U' R2 L2 D' R2 L2 U2","01231203":"B U' B U B U B U' B' U' B2","01231320":"R U' R U R U R U' R' U' R2","01232013":"B2 U B U B' U' B' U' B' U B'","01232130":"F U' F U F U F U' F' U' F2","01232301":"R2 U2 R U2 R2 U2 R2 U2 R U2 R2","01233021":"R2 U R U R' U' R' U' R' U R'","01233102":"F2 U F U F' U' F' U' F' U F'","01233210":"L' R B2 L2 R2 F2 L' R U L2 R2 D L2 R2 U2","01320132":"F' B' U2 B U B' U2 F U' B U","01320213":"F B U2 B' U' B U2 F' U B' U'","01320321":"B' U' B U' B' U B U B2 R' B U B U' B' R U B","01321023":"R' U2 R U2 R' F R U R' U' R' F' R2 U'","01321230":"U2 R' F R' B2 R F' R' B2 R2 U","01321302":"U' L2 U' L U' L U L' U L2 D' U L U' L' D U","01322031":"U' D' L U L' U' D L2 U' L U' L' U L' U L2 U","01322103":"U' F' L' U L U' L' U' L2 F L' U' L' U L U","01322310":"U' D L' U' L U D' L2 U L' U L U' L U' L2 U","01323012":"U' R2 B2 R F R' B2 R F' R U2","01323120":"L U2 L' U2 L F' L' U' L U L F L2 U","01323201":"U' L2 U L' U L' U' L U' L2 D U' L' U L D' U","02130132":"U2 B U' F U2 B' U B U2 B' F' U'","02130213":"U2 R2 F R U R U' R' F' R U2 R' U2 R U'","02130321":"F' L' U L U' L' U' L2 F L' U' L' U L","02131023":"L2 F' L' U' L' U L F L' U2 L U2 L' U'","02131230":"U' R' F R' B2 R F' R' B2 R2","02131302":"D L' U' L U D' L2 U L' U L U' L U' L2","02132031":"L2 U L' U L' U' L U' L2 D U' L' U L D'","02132103":"U2 R' U' R U' R' U R U R2 F' R U R U' R' F U R U2","02132310":"D' L U L' U' D L2 U' L U' L' U L' U L2","02133012":"R2 B2 R F R' B2 R F' R U","02133120":"B' U F' U2 B U' B' U2 B F U'","02133201":"L2 U' L U' L U L' U L2 D' U L U' L' D","02310123":"L2 B2 L' F' L B2 L' F L'","02310231":"R2 U R' U R' U' R U' R2 U' D R' U R D' U","02310312":"B U' F U2 B' U B U2 B' F' U2","02311032":"R' U' R U' R' U R U R2 F' R U R U' R' F U R U","02311203":"R2 U' R U' R U R' U R2 U D' R U' R' D U","02311320":"D R' U' R D' U R2 U R' U R U' R U' R2 U","02312013":"R2 F R U R U' R' F' R U2 R' U2 R U2","02312130":"D' R U R' D U' R2 U' R U' R' U R' U R2 U","02312301":"U2 R2 B2 R F R' B2 R F' R","02313021":"R U' R' U' R U R D R' U' R D' R' U2 R'","02313102":"L' R' U2 R U R' U2 L U' R U2","02313210":"F R U' R' U R U R2 F' R U R U' R' U","03120123":"L F' L B2 L' F L B2 L2","03120231":"U2 F B U2 B' U' B U2 F' U B'","03120312":"U' D R' U' R D' U R2 U R' U R U' R U' R2","03121032":"U' R' U' R U' R' U R U R2 F' R U R U' R' F U R","03121203":"U2 R' U2 R U2 R' F R U R' U' R' F' R2","03121320":"R U2 R D R' U R D' R' U' R' U R U R'","03122013":"U' D' R U R' D U' R2 U' R U' R' U R' U R2","03122130":"U2 R' U L' U2 R U' R' U2 R L","03122301":"R' F R' B2 R F' R' B2 R2 U2","03123021":"U' R2 U R' U R' U' R U' R2 U' D R' U R D'","03123102":"U' R2 U' R U' R U R' U R2 U D' R U' R' D","03123210":"U' F R U' R' U R U R2 F' R U R U' R'","03210132":"L2 D L2 U' L2 D' U L' D L' D' L U' L' U L'","03210213":"U' R2 U' R2 U' R2 U F U F' R2 F U' F' U","03210321":"L U' L F' L' F L' U L F U' F' L' U' L U L'","03211023":"U2 L2 D L2 U' L2 D' U L' D L' D' L U' L' U L' U2","03211230":"R B L B' R' B L' B' R B L' B' R' B L B' U'","03211302":"U2 R2 D' R2 U R2 D U' R D' R D R' U R U' R","03212031":"R2 D' R2 U R2 D U' R D' R D R' U R U' R U2","03212103":"U' R' U L' U2 R U' L R' U L' U2 R U' L U2","03212310":"F U F' R2 F U' F' U' R2 U R2 U R2 U2","03213012":"U R B L B' R' B L' B' R B L' B' R' B L B'","03213120":"U R2 U' R2 U' R2 U F U F' R2 F U' F' U'","03213201":"U2 R2 U' R2 U' R2 U F U F' R2 F U' F'"}
  };
  // <<<LL1_END>>>
  // <<<LL_META_START>>>
  // Standard OLL 57 / PLL 21 case metadata.  The key maps are the exact
  // correspondence between the 1-look table state keys and the standard
  // speedcubing case set (OLL 1..57, PLL Aa..Z).  Generated offline from
  // SpeedCubeDB standard algorithms and verified by tests/cfop.test.js.
  var LL_META = {"ollCases":[{"no":1,"group":"Dot Case","alg":"(R U2 R') (R' F R F') U2 (R' F R F')"},{"no":2,"group":"Dot Case","alg":"F (R U R' U') F' f (R U R' U') f'"},{"no":3,"group":"Dot Case","alg":"y' f (R U R' U') f' (U') F (R U R' U') F'"},{"no":4,"group":"Dot Case","alg":"y' f (R U R' U') f' (U) F (R U R' U') F'"},{"no":5,"group":"Square Shapes","alg":"r' U2 (R U R' U) r"},{"no":6,"group":"Square Shapes","alg":"r U2 (R' U' R U') r'"},{"no":7,"group":"Lightning Shapes","alg":"r (U R' U R) U2 r'"},{"no":8,"group":"Lightning Shapes","alg":"y2 r' (U' R U' R') U2 r"},{"no":9,"group":"Fish Shapes","alg":"y (R U R' U') (R' F R) (R U R' U') F'"},{"no":10,"group":"Fish Shapes","alg":"(R U R' U) (R' F R F') (R U2 R')"},{"no":11,"group":"Lightning Shapes","alg":"M (R U R' U R U2 R') U M'"},{"no":12,"group":"Lightning Shapes","alg":"y' M' (R' U' R U' R' U2 R) U' M"},{"no":13,"group":"Knight Move Shapes","alg":"(r U' r') U' (r U r') (F' U F)"},{"no":14,"group":"Knight Move Shapes","alg":"R' F (R U R') F' R (F U' F')"},{"no":15,"group":"Knight Move Shapes","alg":"(r' U' r) (R' U' R U) (r' U r)"},{"no":16,"group":"Knight Move Shapes","alg":"(r U r') (R U R' U') (r U' r')"},{"no":17,"group":"Dot Case","alg":"(R U R' U) (R' F R F') U2 (R' F R F')"},{"no":18,"group":"Dot Case","alg":"y (R U2 R') (R' F R F') U2 M' (U R U' r')"},{"no":19,"group":"Dot Case","alg":"M U (R U R' U') M' (R' F R F')"},{"no":20,"group":"Dot Case","alg":"(r U R' U') M2 (U R U' R') U' M'"},{"no":21,"group":"OCLL","alg":"(R U R' U) (R U' R' U) (R U2 R')"},{"no":22,"group":"OCLL","alg":"R U2 (R2' U') (R2 U') (R2' U') U' R"},{"no":23,"group":"OCLL","alg":"R2 D (R' U2 R) D' (R' U2 R')"},{"no":24,"group":"OCLL","alg":"(r U R' U') (r' F R F')"},{"no":25,"group":"OCLL","alg":"y (F' r U R') (U' r' F R)"},{"no":26,"group":"OCLL","alg":"y R U2 (R' U' R U') R'"},{"no":27,"group":"OCLL","alg":"(R U R' U) (R U2 R')"},{"no":28,"group":"All Corners Oriented","alg":"(r U R' U') M (U R U' R')"},{"no":29,"group":"Awkward Shapes","alg":"y (R U R') U' (R U' R') (F' U' F) (R U R')"},{"no":30,"group":"Awkward Shapes","alg":"y2 F U (R U2 R') U' (R U2 R') U' F'"},{"no":31,"group":"P Shapes","alg":"(R' U' F) (U R U' R') F' R"},{"no":32,"group":"P Shapes","alg":"S (R U R' U') (R' F R f')"},{"no":33,"group":"T Shapes","alg":"(R U R' U') (R' F R F')"},{"no":34,"group":"C Shapes","alg":"y2 R U R2 U' R' F (R U R U') F'"},{"no":35,"group":"Fish Shapes","alg":"(R U2 R') (R' F R F') (R U2 R')"},{"no":36,"group":"W Shapes","alg":"y2 (L' U' L U') (L' U L U) (L F' L' F)"},{"no":37,"group":"Fish Shapes","alg":"F R (U' R' U') (R U R') F'"},{"no":38,"group":"W Shapes","alg":"(R U R' U) (R U' R' U') (R' F R F')"},{"no":39,"group":"Lightning Shapes","alg":"y L F' (L' U' L U) F U' L'"},{"no":40,"group":"Lightning Shapes","alg":"y R' F (R U R' U') F' U R"},{"no":41,"group":"Awkward Shapes","alg":"y2 (R U R' U) (R U2 R') F (R U R' U') F'"},{"no":42,"group":"Awkward Shapes","alg":"(R' U' R U') (R' U2 R) F (R U R' U') F'"},{"no":43,"group":"P Shapes","alg":"y R' U' (F' U F) R"},{"no":44,"group":"P Shapes","alg":"f (R U R' U') f'"},{"no":45,"group":"T Shapes","alg":"F (R U R' U') F'"},{"no":46,"group":"C Shapes","alg":"R' U' (R' F R F') U R"},{"no":47,"group":"L Shapes","alg":"F' (L' U' L U) (L' U' L U) F"},{"no":48,"group":"L Shapes","alg":"F (R U R' U') (R U R' U') F'"},{"no":49,"group":"L Shapes","alg":"y2 r U' (r2 U) (r2 U) (r2) U' r"},{"no":50,"group":"L Shapes","alg":"r' U (r2 U') (r2 U') (r2) U r'"},{"no":51,"group":"Line Shapes","alg":"f (R U R' U') (R U R' U') f'"},{"no":52,"group":"Line Shapes","alg":"y2 R' (F' U' F U') (R U R' U) R"},{"no":53,"group":"L Shapes","alg":"(r' U' R U') (R' U R U') (R' U2 r)"},{"no":54,"group":"L Shapes","alg":"(r U R' U) (R U' R' U) (R U2 r')"},{"no":55,"group":"Line Shapes","alg":"R U2 R2 (U' R U' R') U2 (F R F')"},{"no":56,"group":"Line Shapes","alg":"(r U r') (U R U' R') (U R U' R') (r U' r')"},{"no":57,"group":"All Corners Oriented","alg":"(R U R' U') M' (U R U' r')"}],"ollKeyToNo":{"10010000":28,"10010011":32,"10010022":44,"10010102":38,"10010110":41,"10010121":7,"10010201":36,"10010212":12,"10010220":30,"10011001":43,"10011012":6,"10011020":37,"10011100":29,"10011111":54,"10011122":50,"10011202":8,"10011210":9,"10011221":49,"10012002":31,"10012010":35,"10012021":5,"10012101":11,"10012112":47,"10012120":10,"10012200":42,"10012211":48,"10012222":53,"10100000":57,"10100011":33,"10100022":45,"10100102":39,"10100110":46,"10100121":13,"10100201":39,"10100212":16,"10100220":34,"10101001":46,"10101012":14,"10101020":40,"10101100":33,"10101111":55,"10101122":51,"10101202":16,"10101210":14,"10101221":52,"10102002":34,"10102010":40,"10102021":15,"10102101":13,"10102112":52,"10102120":15,"10102200":45,"10102211":51,"10102222":56,"11000000":28,"11000011":31,"11000022":43,"11000102":37,"11000110":44,"11000121":5,"11000201":35,"11000212":6,"11000220":32,"11001001":42,"11001012":8,"11001020":36,"11001100":30,"11001111":53,"11001122":49,"11001202":9,"11001210":12,"11001221":48,"11002002":29,"11002010":38,"11002021":11,"11002101":10,"11002112":50,"11002120":7,"11002200":41,"11002211":47,"11002222":54,"11110011":24,"11110022":23,"11110102":25,"11110110":23,"11110121":27,"11110201":25,"11110212":26,"11110220":24,"11111001":23,"11111012":26,"11111020":25,"11111100":24,"11111111":21,"11111122":22,"11111202":26,"11111210":26,"11111221":22,"11112002":24,"11112010":25,"11112021":27,"11112101":27,"11112112":22,"11112120":27,"11112200":23,"11112211":22,"11112222":21,"00000000":20,"00000011":19,"00000022":18,"00000102":17,"00000110":18,"00000121":3,"00000201":17,"00000212":4,"00000220":19,"00001001":18,"00001012":4,"00001020":17,"00001100":19,"00001111":1,"00001122":2,"00001202":4,"00001210":4,"00001221":2,"00002002":19,"00002010":17,"00002021":3,"00002101":3,"00002112":2,"00002120":3,"00002200":18,"00002211":2,"00002222":1,"00110000":28,"00110011":30,"00110022":41,"00110102":35,"00110110":42,"00110121":10,"00110201":37,"00110212":9,"00110220":29,"00111001":44,"00111012":12,"00111020":38,"00111100":31,"00111111":53,"00111122":47,"00111202":6,"00111210":8,"00111221":50,"00112002":32,"00112010":36,"00112021":7,"00112101":5,"00112112":48,"00112120":11,"00112200":43,"00112211":49,"00112222":54,"01010000":57,"01010011":34,"01010022":46,"01010102":40,"01010110":45,"01010121":15,"01010201":40,"01010212":14,"01010220":33,"01011001":45,"01011012":16,"01011020":39,"01011100":34,"01011111":56,"01011122":52,"01011202":14,"01011210":16,"01011221":51,"01012002":33,"01012010":39,"01012021":13,"01012101":15,"01012112":51,"01012120":13,"01012200":46,"01012211":52,"01012222":55,"01100000":28,"01100011":29,"01100022":42,"01100102":36,"01100110":43,"01100121":11,"01100201":38,"01100212":8,"01100220":31,"01101001":41,"01101012":9,"01101020":35,"01101100":32,"01101111":54,"01101122":48,"01101202":12,"01101210":6,"01101221":47,"01102002":30,"01102010":37,"01102021":10,"01102101":7,"01102112":49,"01102120":5,"01102200":44,"01102211":50,"01102222":53},"pllCases":{"Aa":{"group":"Adj Swap","alg":"x (R' U R') D2 (R U' R') D2 R2 x'"},"Ab":{"group":"Adj Swap","alg":"x R2 D2 (R U R') D2 (R U' R) x'"},"E":{"group":"Opp Swap","alg":"y x' (R U' R' D) (R U R' D') (R U R' D) (R U' R' D') x"},"F":{"group":"Adj Swap","alg":"y (R' U' F') (R U R' U') R' F R2 (U' R' U') (R U R' U) R"},"Ga":{"group":"Adj Swap","alg":"R2 (U R' U R' U' R U') R2 D (U' R' U R) D'"},"Gb":{"group":"Adj Swap","alg":"(R' U' R U) D' R2 (U R' U R U' R U') R2 D"},"Gc":{"group":"Adj Swap","alg":"R2 (U' R U' R U R' U) R2 D' (U R U' R') D"},"Gd":{"group":"Adj Swap","alg":"(R U R' U') D R2 (U' R U' R' U R' U) R2 D'"},"H":{"group":"EPLL","alg":"(M2 U' M2) U2 (M2 U' M2)"},"Ja":{"group":"Adj Swap","alg":"y (R' U L') U2 (R U' R') U2 R L"},"Jb":{"group":"Adj Swap","alg":"(R U R' F') (R U R' U') R' F R2 U' R'"},"Na":{"group":"Opp Swap","alg":"(R U R' U) (R U R' F') (R U R' U') R' F R2 U' R' U2 (R U' R')"},"Nb":{"group":"Opp Swap","alg":"(R' U R U' R') (F' U' F) (R U R') (F R' F') (R U' R)"},"Ra":{"group":"Adj Swap","alg":"y (R U' R' U') (R U R D) (R' U' R D') (R' U2 R')"},"Rb":{"group":"Adj Swap","alg":"(R' U2) (R U2) (R' F R) (U R' U' R') F' R2"},"T":{"group":"Adj Swap","alg":"(R U R' U') (R' F R2) (U' R' U') (R U R' F')"},"Ua":{"group":"EPLL","alg":"y2 (M2 U M) U2 (M' U M2)"},"Ub":{"group":"EPLL","alg":"y2 (M2 U' M) U2 (M' U' M2)"},"V":{"group":"Opp Swap","alg":"(R' U R' U') (R D' R' D) (R' U D') (R2 U' R2) D R2"},"Y":{"group":"Opp Swap","alg":"F R (U' R' U') (R U R' F') (R U R' U') (R' F R F')"},"Z":{"group":"EPLL","alg":"(M2 U) (M2 U) (M' U2) M2 (U2 M')"}},"pllKeyToName":{"10230132":"Rb","10230213":"Ra","10230321":"F","10231023":"Ja","10231230":"Aa","10231302":"Gd","10232031":"Gc","10232103":"T","10232310":"Ga","10233012":"Ab","10233120":"Jb","10233201":"Gb","10320123":"E","10320231":"V","10320312":"V","10321032":"Nb","10321203":"Y","10321320":"V","10322013":"Y","10322130":"Y","10322301":"E","10323021":"V","10323102":"Y","10323210":"Na","12030123":"Aa","12030231":"Gc","12030312":"Rb","12031032":"T","12031203":"Gb","12031320":"Gd","12032013":"Ra","12032130":"Ga","12032301":"Ab","12033021":"Ja","12033102":"Jb","12033210":"F","12300132":"Ua","12300213":"Ua","12300321":"Z","12301023":"Ua","12301230":"H","12301302":"Ub","12302031":"Ub","12302103":"Z","12302310":"Ub","12303012":"Skip","12303120":"Ua","12303201":"Ub","13020132":"Gc","13020213":"Gb","13020321":"F","13021023":"Gd","13021230":"Ab","13021302":"Rb","13022031":"Ja","13022103":"T","13022310":"Ra","13023012":"Aa","13023120":"Ga","13023201":"Jb","13200123":"Aa","13200231":"Gb","13200312":"Ra","13201032":"F","13201203":"Gd","13201320":"Ga","13202013":"Ja","13202130":"Gc","13202301":"Ab","13203021":"Jb","13203102":"Rb","13203210":"T","20130123":"Ab","20130231":"Rb","20130312":"Gd","20131032":"T","20131203":"Ra","20131320":"Ja","20132013":"Ga","20132130":"Jb","20132301":"Aa","20133021":"Gc","20133102":"Gb","20133210":"F","20310132":"Gd","20310213":"Ga","20310321":"F","20311023":"Gc","20311230":"Ab","20311302":"Ja","20312031":"Rb","20312103":"T","20312310":"Jb","20313012":"Aa","20313120":"Gb","20313201":"Ra","21030132":"Y","21030213":"V","21030321":"Nb","21031023":"Y","21031230":"E","21031302":"Y","21032031":"Y","21032103":"Na","21032310":"V","21033012":"E","21033120":"V","21033201":"V","21300123":"Aa","21300231":"Gd","21300312":"Ja","21301032":"T","21301203":"Ga","21301320":"Gc","21302013":"Jb","21302130":"Gb","21302301":"Ab","21303021":"Rb","21303102":"Ra","21303210":"F","23010123":"H","23010231":"Ub","23010312":"Ua","23011032":"Z","23011203":"Ub","23011320":"Ub","23012013":"Ua","23012130":"Ub","23012301":"Skip","23013021":"Ua","23013102":"Ua","23013210":"Z","23100132":"Gb","23100213":"Gd","23100321":"T","23101023":"Ga","23101230":"Ab","23101302":"Ra","23102031":"Jb","23102103":"F","23102310":"Ja","23103012":"Aa","23103120":"Gc","23103201":"Rb","30120132":"Ub","30120213":"Ub","30120321":"Z","30121023":"Ub","30121230":"Skip","30121302":"Ua","30122031":"Ua","30122103":"Z","30122310":"Ua","30123012":"H","30123120":"Ub","30123201":"Ua","30210123":"Ab","30210231":"Ra","30210312":"Ga","30211032":"F","30211203":"Ja","30211320":"Jb","30212013":"Gc","30212130":"Rb","30212301":"Aa","30213021":"Gb","30213102":"Gd","30213210":"T","31020123":"Ab","31020231":"Ja","31020312":"Gc","31021032":"T","31021203":"Jb","31021320":"Rb","31022013":"Gb","31022130":"Ra","31022301":"Aa","31023021":"Gd","31023102":"Ga","31023210":"F","31200132":"Ra","31200213":"Ja","31200321":"T","31201023":"Jb","31201230":"Aa","31201302":"Ga","31202031":"Gb","31202103":"F","31202310":"Gc","31203012":"Ab","31203120":"Rb","31203201":"Gd","32010132":"Ga","32010213":"Gc","32010321":"T","32011023":"Gb","32011230":"Ab","32011302":"Jb","32012031":"Ra","32012103":"F","32012310":"Rb","32013012":"Aa","32013120":"Gd","32013201":"Ja","32100123":"E","32100231":"Y","32100312":"Y","32101032":"Na","32101203":"V","32101320":"Y","32102013":"V","32102130":"V","32102301":"E","32103021":"Y","32103102":"V","32103210":"Nb","01230231":"Ua","01230312":"Ub","01231032":"Z","01231203":"Ua","01231320":"Ua","01232013":"Ub","01232130":"Ua","01232301":"H","01233021":"Ub","01233102":"Ub","01233210":"Z","01320132":"Ja","01320213":"Jb","01320321":"F","01321023":"Rb","01321230":"Aa","01321302":"Gc","01322031":"Gd","01322103":"T","01322310":"Gb","01323012":"Ab","01323120":"Ra","01323201":"Ga","02130132":"Jb","02130213":"Rb","02130321":"T","02131023":"Ra","02131230":"Aa","02131302":"Gb","02132031":"Ga","02132103":"F","02132310":"Gd","02133012":"Ab","02133120":"Ja","02133201":"Gc","02310123":"Aa","02310231":"Ga","02310312":"Jb","02311032":"F","02311203":"Gc","02311320":"Gb","02312013":"Rb","02312130":"Gd","02312301":"Ab","02313021":"Ra","02313102":"Ja","02313210":"T","03120123":"Ab","03120231":"Jb","03120312":"Gb","03121032":"F","03121203":"Rb","03121320":"Ra","03122013":"Gd","03122130":"Ja","03122301":"Aa","03123021":"Ga","03123102":"Gc","03123210":"T","03210132":"V","03210213":"Y","03210321":"Na","03211023":"V","03211230":"E","03211302":"V","03212031":"V","03212103":"Nb","03212310":"Y","03213012":"E","03213120":"Y","03213201":"Y"}};
  // <<<LL_META_END>>>

  var AUF_SEQ = [[], ['U'], ['U2'], ["U'"]];

  function oriSolved(cube) {
    return edgeMaskKey(cube) === '1111' && cornerKey(cube) === '0000';
  }
  function pllSolved(cube) {
    return cornerPerm(cube) === '0123' && edgePerm(cube) === '0123';
  }
  function llKeyOf(cube, kind) {
    if (kind === 'oll') {
      var ck = cornerKey(cube);
      return ck === null ? null : edgeMaskKey(cube) + ck;
    }
    var cp = cornerPerm(cube), ep = edgePerm(cube);
    return (cp === null || ep === null) ? null : cp + ep;
  }
  function llSolvedWith(cube, kind) {
    return kind === 'oll' ? oriSolved(cube) : (oriSolved(cube) && pllSolved(cube));
  }

  // simplify a move-string list (adjacent same-face turns) and return it
  function simplifyMoves(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var p = moveInfo(list[i]);
      if (out.length) {
        var q = moveInfo(out[out.length - 1]);
        if (p.face === q.face) {
          var amt = (q.amount + p.amount) % 4;
          if (amt === 0) { out.pop(); continue; }
          out[out.length - 1] = p.face + (amt === 1 ? '' : (amt === 2 ? '2' : "'"));
          continue;
        }
      }
      out.push(p.name);
    }
    return out;
  }

  // All table algs that solve `cube` for this stage, one per AUF rotation.
  // Every candidate is executed on a probe cube first; anything that does not
  // actually finish the stage is dropped.
  function llOptions(cube, kind) {
    var tbl = kind === 'oll' ? LL1.oll : LL1.pll;
    var out = [];
    for (var b = 0; b < 4; b++) {
      var probe = fastClone(cube);
      if (b) fastApplySeq(probe, AUF_SEQ[b]);
      if (llSolvedWith(probe, kind)) {  // AUF-only finish (skip case)
        out.push({ pre: AUF_SEQ[b], body: [], key: "", seq: AUF_SEQ[b].slice() });
        continue;
      }
      var key = llKeyOf(probe, kind);
      if (!key) continue;
      var alg = tbl[key];
      if (!alg) continue;
      var body = alg.split(' ');
      fastApplySeq(probe, body);
      if (!llSolvedWith(probe, kind)) continue;
      out.push({ pre: AUF_SEQ[b], body: body, key: key, seq: AUF_SEQ[b].concat(body) });
    }
    return out;
  }

  // index of the first prefix that satisfies `pred` (0 = already satisfied)
  function checkpoint(cube, seq, pred) {
    var c = fastClone(cube);
    if (pred(c)) return 0;
    for (var k = 0; k < seq.length; k++) {
      fastApplyMove(c, seq[k]);
      if (pred(c)) return k + 1;
    }
    return seq.length;
  }

  function pushAlg(cube, seq, splitAt, stageA, stageB, formula, caseName, steps) {
    for (var i = 0; i < seq.length; i++) {
      var st = i < splitAt ? stageA : stageB;
      fastApplyMove(cube, seq[i]);
      steps.push({ move: seq[i], stage: st, formula: formula, case: caseName });
    }
  }

  // Standard OLL/PLL labels from LL_META.  The orientation/permutation
  // keys are table-internal; users and the demo should see the same case
  // names used by speedcubers (OLL 1..57, PLL Aa..Z).
  function ollName(key) {
    if (!key) return 'OLL skip';
    var no = LL_META.ollKeyToNo[key];
    if (no) return 'OLL ' + no;
    return eoCaseName(parseInt(key.slice(0, 4), 2)) + ' / ' + coCaseName(key.slice(4));
  }
  function pllName(key) {
    if (!key) return 'PLL skip';
    var name = LL_META.pllKeyToName[key];
    if (name === 'Skip') return 'PLL skip';
    if (name) return 'PLL ' + name;
    return cpCaseName(key.slice(0, 4)) + ' + ' + epCaseName(key.slice(4));
  }

  // One-look OLL + PLL, with joint AUF-aware selection.
  function solveLL(cube, steps) {
    var lastMove = steps.length ? steps[steps.length - 1].move : null;
    var ollChoices = oriSolved(cube) ? [{ seq: [], key: '', pre: [], body: [] }] : llOptions(cube, 'oll');
    if (!ollChoices.length) return { ok: false, fallback: true, reason: 'OLL-1look table miss' };

    var best = null;
    for (var i = 0; i < ollChoices.length; i++) {
      var oc = ollChoices[i];
      var c1 = fastClone(cube);
      if (oc.seq.length) fastApplySeq(c1, oc.seq);
      var ollMerged = simplifyMoves((lastMove ? [lastMove] : []).concat(oc.seq));
      var ollLast = ollMerged.length ? ollMerged[ollMerged.length - 1] : lastMove;
      if (pllSolved(c1)) {
        if (!best || ollMerged.length < best.total) {
          best = { total: ollMerged.length, oc: oc, pc: null };
        }
        continue;
      }
      var pllChoices = llOptions(c1, 'pll');
      if (!pllChoices.length) continue;
      for (var j = 0; j < pllChoices.length; j++) {
        var pc = pllChoices[j];
        var merged = simplifyMoves((lastMove ? [lastMove] : []).concat(oc.seq, pc.seq));
        if (!best || merged.length < best.total) {
          best = { total: merged.length, oc: oc, pc: pc };
        }
      }
      if (ollLast === null) break;
    }
    if (!best) return { ok: false, fallback: true, reason: 'PLL-1look table miss' };

    // OLL: split at the move that completes edge orientation (the alg is a
    // single look, but the demo still shows when the edges become oriented).
    var oc2 = best.oc, pc2 = best.pc;
    if (oc2.seq.length) {
      var split = checkpoint(cube, oc2.seq, function (c) { return edgeMaskKey(c) === '1111'; });
      var name = ollName(oc2.key);
      pushAlg(cube, oc2.seq, split, STAGE.OLL_E, STAGE.OLL_C,
        'OLL-1look ' + name + ' \u00b7 ' + (oc2.pre.concat(oc2.body)).join(' '), name, steps);
      if (!oriSolved(cube)) return { ok: false, reason: 'OLL-1look \u672a\u5b8c\u6210\u68f1/\u89d2\u671d\u5411' };
    }
    if (pc2 && pc2.seq.length) {
      var split2 = checkpoint(cube, pc2.seq, function (c) { return cornerPerm(c) === '0123'; });
      var name2 = pllName(pc2.key);
      pushAlg(cube, pc2.seq, split2, STAGE.PLL_C, STAGE.PLL_E,
        'PLL-1look ' + name2 + ' \u00b7 ' + (pc2.pre.concat(pc2.body)).join(' '), name2, steps);
    }
    return { ok: true };
  }

  // ---------------------------------------------------------------------
  // Legacy 2-look path (fallback only).
  // ---------------------------------------------------------------------
  function applyEntry(cube, entry, stage, caseName, steps) {
    if (!entry || !entry.moves) return false;
    record(cube, entry.moves, stage,
      stage + ' ' + caseName + ' \u00b7 ' + (entry.label || ''), steps, caseName);
    return true;
  }

  function solveOLL2(cube, steps) {
    var maskKey = edgeMaskKey(cube);
    if (maskKey !== '1111') {
      var eo = TABLES.EO[maskKey];
      if (!eo) return { ok: false, reason: 'OLL-\u68f1\u671d\u5411\u672a\u77e5\u72b6\u6001 ' + maskKey };
      if (!applyEntry(cube, eo, STAGE.OLL_E, eoCaseName(parseInt(maskKey, 2)), steps)) return { ok: false, reason: 'OLL-\u68f1\u516c\u5f0f\u7f3a\u5931' };
      if (edgeMaskKey(cube) !== '1111') return { ok: false, reason: 'OLL-\u68f1\u671d\u5411\u672a\u5b8c\u6210' };
    }

    var ck = cornerKey(cube);
    if (ck === null) return { ok: false, reason: 'OLL-\u89d2\u671d\u5411\u72b6\u6001\u65e0\u6548' };
    if (ck !== '0000') {
      var co = TABLES.CO[ck];
      if (!co) return { ok: false, reason: 'OLL-\u89d2\u671d\u5411\u672a\u77e5\u72b6\u6001 ' + ck + ' (' + coCaseName(ck) + ')' };
      if (!applyEntry(cube, co, STAGE.OLL_C, coCaseName(ck), steps)) return { ok: false, reason: 'OLL-\u89d2\u516c\u5f0f\u7f3a\u5931' };
      if (cornerKey(cube) !== '0000') return { ok: false, reason: 'OLL-\u89d2\u671d\u5411\u672a\u5b8c\u6210' };
    }
    return { ok: true };
  }

  function solvePLL2(cube, steps) {
    var cp = cornerPerm(cube);
    if (cp === null) return { ok: false, reason: 'PLL-\u89d2\u6392\u5217\u72b6\u6001\u65e0\u6548' };
    if (cp !== '0123') {
      var ctab = TABLES.CP[cp];
      if (!ctab) return { ok: false, reason: 'PLL-\u89d2\u6392\u5217\u672a\u77e5\u72b6\u6001 ' + cp };
      if (!applyEntry(cube, ctab, STAGE.PLL_C, cpCaseName(cp), steps)) return { ok: false, reason: 'PLL-\u89d2\u516c\u5f0f\u7f3a\u5931' };
      if (cornerPerm(cube) !== '0123') return { ok: false, reason: 'PLL-\u89d2\u6392\u5217\u672a\u5b8c\u6210' };
    }

    var ep = edgePerm(cube);
    if (ep === null) return { ok: false, reason: 'PLL-\u68f1\u6392\u5217\u72b6\u6001\u65e0\u6548' };
    if (ep !== '0123') {
      var etab = EP_GRIP[ep];
      if (!etab) return { ok: false, reason: 'PLL-\u68f1\u6392\u5217\u672a\u77e5\u72b6\u6001 ' + ep };
      record(cube, etab.moves, STAGE.PLL_E,
        'PLL-\u68f1\u6392\u5217 ' + epCaseName(ep) + ' \u00b7 ' + etab.label, steps, epCaseName(ep));
      if (edgePerm(cube) !== '0123' || cornerPerm(cube) !== '0123') return { ok: false, reason: 'PLL-\u68f1\u6392\u5217\u672a\u5b8c\u6210' };
    }
    return { ok: true };
  }

  function crossSolved(cube) {
    var t = [[0, -1, 1], [1, -1, 0], [0, -1, -1], [-1, -1, 0]];
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, t[i]);
      if (!cu || cube.colorAt(cu, N.D) !== 'D') return false;
    }
    return true;
  }

  // ---------------------------------------------------------------------
  // Result shaping
  // ---------------------------------------------------------------------
  // Adjacent same-face turns are merged / cancelled.  This is the single
  // implementation behind simplifySteps(); the traced variant additionally
  // records, for every simplified step, which raw solver steps were folded
  // into it (and which raw steps cancelled out completely).  This mapping is
  // the explicit raw <-> simplified boundary contract consumed by the
  // teaching layer (Issue #3): it never changes the simplified move list.
  function simplifyStepsWithMap(steps) {
    var out = [];
    var src = [];        // src[k] = raw step indexes folded into out[k], in order
    var cancelled = [];  // raw step groups that cancel to the identity
    function stagesOf(indexes) {
      var seen = [], list = [];
      for (var i = 0; i < indexes.length; i++) {
        var st = steps[indexes[i]].stage || '';
        if (seen.indexOf(st) < 0) { seen.push(st); list.push(st); }
      }
      return list;
    }
    function movesOf(indexes) {
      var list = [];
      for (var i = 0; i < indexes.length; i++) list.push(moveInfo(steps[indexes[i]].move).name);
      return list;
    }
    for (var i = 0; i < steps.length; i++) {
      var cur = steps[i];
      var cp = moveInfo(cur.move);
      if (out.length) {
        var prev = out[out.length - 1];
        var pp = moveInfo(prev.move);
        if (pp.face === cp.face) {
          var amount = (pp.amount + cp.amount) % 4;
          if (amount === 0) {
            var ci = src[src.length - 1].concat([i]);
            var cst = stagesOf(ci);
            cancelled.push({
              rawIndexes: ci, rawMoves: movesOf(ci), stages: cst,
              crossStage: cst.length > 1
            });
            out.pop();
            src.pop();
            continue;
          }
          var merged = {
            move: pp.face + (amount === 1 ? '' : (amount === 2 ? '2' : "'")),
            stage: prev.stage,
            formula: prev.formula,
            case: prev.case || ''
          };
          if (prev.slot) merged.slot = prev.slot;
          out[out.length - 1] = merged;
          src[src.length - 1].push(i);
          continue;
        }
      }
      var next = { move: cp.name, stage: cur.stage, formula: cur.formula, case: cur.case || '' };
      if (cur.slot) next.slot = cur.slot;
      out.push(next);
      src.push([i]);
    }
    var map = [];
    for (var k = 0; k < out.length; k++) {
      var ri = src[k];
      var sts = stagesOf(ri);
      map.push({
        move: out[k].move,
        rawIndexes: ri.slice(),
        rawMoves: movesOf(ri),
        stages: sts,
        crossStage: sts.length > 1,
        merged: ri.length > 1,
        kind: ri.length > 1 ? 'merge' : 'single'
      });
    }
    return { steps: out, map: map, cancelled: cancelled };
  }

  function simplifySteps(steps) {
    return simplifyStepsWithMap(steps).steps;
  }

  function groupStages(steps) {
    var stages = [];
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      var last = stages.length ? stages[stages.length - 1] : null;
      if (!last || last.name !== s.stage) {
        last = { name: s.stage, moves: [], cases: [] };
        stages.push(last);
      }
      last.moves.push(s.move);
      if (s.case && last.cases.indexOf(s.case) < 0) last.cases.push(s.case);
    }
    return stages;
  }

  function fail(reason) {
    return {
      ok: false, moves: [], steps: [], stages: [],
      rawSteps: [], rawStages: [], stepMap: [], cancelled: [],
      reason: reason
    };
  }

  function prepareInput(cubeState) {
    if (cubeState && typeof cubeState.toState === 'function' && typeof cubeState.clone === 'function') {
      return ensureKeys(cubeState.clone());
    }
    if (typeof cubeState === 'string') {
      var c = new CM();
      c.applySequence(cubeState);
      return ensureKeys(c);
    }
    if (cubeState && Array.isArray(cubeState.cubies)) return ensureKeys(CM.fromState(cubeState));
    return null;
  }

  // Cheapest first F2L insertion after a given cross, used to rank cross
  // alternatives before spending time on a full F2L/LL search.
  function bestFirstPairLen(cube) {
    var best = Infinity;
    for (var si = 0; si < 4; si++) {
      var s = SLOTS[si];
      if (slotSolved(cube, s)) return 0;
      var code = pairCode(cube, s);
      var entry = code >= 0 ? SLOT_DATA.tables[si][String(code)] : null;
      if (!entry) continue;
      var seq = SOL_PRE[entry[0]].concat(SLOT_DATA.slotAlgs[si][entry[1]]);
      var trial = fastClone(cube);
      fastApplySeq(trial, seq);
      if (slotSolved(trial, s) && crossSolved(trial)) best = Math.min(best, seq.length);
    }
    return best;
  }

  function pairInsertions(cube, si) {
    var s = SLOTS[si];
    if (slotSolved(cube, s)) return [[]];
    var code = pairCode(cube, s);
    var entry = code >= 0 ? SLOT_DATA.tables[si][String(code)] : null;
    if (!entry) return [];
    var seq = SOL_PRE[entry[0]].concat(SLOT_DATA.slotAlgs[si][entry[1]]);
    var trial = fastClone(cube);
    fastApplySeq(trial, seq);
    return slotSolved(trial, s) ? [seq] : [];
  }

  function bestTwoPairLen(cube) {
    var best = Infinity;
    for (var a = 0; a < 4; a++) {
      var firsts = pairInsertions(cube, a);
      for (var fa = 0; fa < firsts.length; fa++) {
        var c1 = fastClone(cube);
        fastApplySeq(c1, firsts[fa]);
        for (var b = 0; b < 4; b++) {
          if (b === a) continue;
          var seconds = pairInsertions(c1, b);
          for (var fb = 0; fb < seconds.length; fb++) {
            var c2 = fastClone(c1);
            fastApplySeq(c2, seconds[fb]);
            if (crossSolved(c2) && slotSolved(c2, SLOTS[a]) && slotSolved(c2, SLOTS[b])) {
              var len = firsts[fa].length + seconds[fb].length;
              if (len < best) best = len;
            }
          }
        }
      }
    }
    return best;
  }

  function crossPlansFor(cube, baseMoves) {
    var base = fastClone(cube);
    fastApplySeq(base, baseMoves);
    var baseScore = baseMoves.length + bestTwoPairLen(base);
    var plans = [{ moves: baseMoves.slice(), score: baseScore }];
    if (!LBL || typeof LBL._crossCandidates !== 'function') return plans;
    var alts = LBL._crossCandidates(cube, BUDGET.crossExtra, BUDGET.crossCandLimit) || [];
    var scored = [];
    for (var i = 0; i < alts.length; i++) {
      var c = fastClone(cube);
      fastApplySeq(c, alts[i]);
      if (!crossSolved(c)) continue;
      var pairLen = bestTwoPairLen(c);
      if (pairLen === Infinity) continue;
      scored.push({ moves: alts[i], score: alts[i].length + pairLen });
    }
    scored.sort(function (a, b) { return a.score - b.score; });
    var seen = {};
    seen[baseMoves.join(' ')] = 1;
    for (var j = 0; j < scored.length && plans.length < BUDGET.maxPlans; j++) {
      var sig = scored[j].moves.join(' ');
      if (seen[sig]) continue;
      // Only pay for a full F2L/LL search when the setup is genuinely better.
      if (scored[j].score > baseScore + BUDGET.planScoreSlack) continue;
      seen[sig] = 1;
      plans.push(scored[j]);
    }
    return plans;
  }

  function evaluateCrossPlan(cube, plan) {
    var work = fastClone(cube);
    var st = [];
    record(work, plan.moves, STAGE.CROSS,
      '\u767d\u5341\u5b57 BFS\u5019\u9009 (' + plan.moves.length + ' \u6b65)', st, 'Cross');
    if (!crossSolved(work)) return null;
    var tf0 = PROF ? nowMs() : 0;
    var f = f2lCandidates(work);
    if (PROF) PROF.f2l += nowMs() - tf0;
    if (!f.ok) return null;
    var best = null;
    for (var ci = 0; ci < f.cands.length && ci < BUDGET.llCandEvals; ci++) {
      var cand = f.cands[ci];
      var probeSteps = st.concat(cand.steps);
      var beforeLL = probeSteps.length;
      var probeCube = fastClone(cand.cube);
      var llPath = '1look';
      var tl0 = PROF ? nowMs() : 0;
      var lr = solveLL(probeCube, probeSteps);
      if (PROF) PROF.ll += nowMs() - tl0;
      if (!lr.ok) {
        if (!lr.fallback) continue;
        llPath = '2look';          // 表 miss 才落到两段式（回归测试要能断言这条没发生）
        var o = solveOLL2(probeCube, probeSteps);
        if (!o.ok) continue;
        var p2 = solvePLL2(probeCube, probeSteps);
        if (!p2.ok) continue;
      }
      var llMoves = probeSteps.length - beforeLL;
      var est = simplifyMoves(probeSteps.map(function (x) { return x.move; })).length;
      if (!best || est < best.est) best = { est: est, steps: probeSteps, cube: probeCube,
                                          ll: llPath, llMoves: llMoves };
    }
    return best;
  }

  function solveCanonical(cubeState) {
    var cube;
    try {
      cube = prepareInput(cubeState);
    } catch (e) {
      return fail('\u72b6\u6001\u8f7d\u5165\u5931\u8d25\uff1a' + (e && e.message ? e.message : e));
    }
    if (!cube) return fail('\u65e0\u6cd5\u8bc6\u522b\u7684\u9b54\u65b9\u72b6\u6001\u8f93\u5165');
    try {
    if (cube.isSolved()) {
      return {
        ok: true, moves: [], steps: [], stages: [],
        rawSteps: [], rawStages: [], stepMap: [], cancelled: [],
        solvedAlready: true
      };
    }
    var original = cube.clone();
    var steps = [];

    if (!LBL || typeof LBL._solveCross !== 'function') {
      return fail('\u767d\u5341\u5b57 BFS \u8868\u4e0d\u53ef\u7528\uff08CubeSolver._solveCross \u672a\u5bfc\u51fa\uff09');
    }
    var crossMoves = LBL._solveCross(cube);
    if (!crossMoves) return fail('\u767d\u5341\u5b57\u72b6\u6001\u4e0d\u5728\u53ef\u8fbe\u8868\u4e2d');
    PROF = PROFILE ? { crossPlans: 0, f2l: 0, ll: 0 } : null;
    var tc0 = PROF ? nowMs() : 0;
    var plans = crossPlansFor(cube, crossMoves);
    if (PROF) PROF.crossPlans += nowMs() - tc0;
    var pick = null;
    for (var pi = 0; pi < plans.length; pi++) {
      var ev = evaluateCrossPlan(cube, plans[pi]);
      if (ev && (!pick || ev.est < pick.est)) pick = ev;
    }
    if (!pick) return fail('F2L \u56db\u7ec4\u672a\u5168\u90e8\u5b8c\u6210');
    cube = pick.cube;
    steps = pick.steps;
    if (!cube.isSolved()) return fail('\u6c42\u89e3\u5b8c\u6210\u540e\u9b54\u65b9\u4ecd\u672a\u590d\u539f');

    var simple = simplifySteps(steps);
    var check = original.clone();
    check.applySequence(simple.map(function (s) { return s.move; }));
    if (!check.isSolved()) simple = steps;

    return {
      ok: true,
      moves: simple.map(function (s) { return s.move; }),
      steps: simple,
      stages: groupStages(simple),
      rawSteps: steps,
      rawStages: groupStages(steps),
      solvedAlready: false,
      method: METHOD,
      llPath: pick.ll || '',
      llMoves: (typeof pick.llMoves === 'number') ? pick.llMoves : null,
      timings: PROF ? { crossPlansMs: +PROF.crossPlans.toFixed(2), f2lMs: +PROF.f2l.toFixed(2), llMs: +PROF.ll.toFixed(2) } : undefined
    };
    } catch (e) {
      return fail('\u6c42\u89e3\u5f02\u5e38\uff1a' + (e && e.message ? e.message : e));
    }
  }

  // The CFOP engine is written in the classic white-bottom frame (cross on D,
  // last layer on U).  Public input/output is WCA white-top/green-front, so
  // rotate into the engine frame and rewrite U<->D, R<->L on the way out.
  function userFormula(text) {
    return String(text || '').replace(/(^|[^A-Za-z0-9'])([UDLRFB])(2|')?(?![A-Za-z0-9'])/g,
      function (all, pre, face, suffix) {
        return pre + CM.rotateMoveName(face + (suffix || ''), CM.ROT_Z_180);
      });
  }
  // Engine frame -> public (white-top / green-front) F2L slot names.
  var USER_SLOT = { FR: 'UFL', BR: 'UBL', BL: 'UBR', FL: 'URF' };
  function mapStepToUser(st) {
    var out = {
      move: CM.rotateMoveName(st.move, CM.ROT_Z_180),
      stage: st.stage,
      formula: userFormula(st.formula),
      case: st.case || ''
    };
    if (st.slot) out.slot = USER_SLOT[st.slot] || '';
    return out;
  }
  function sameStepMeta(a, b) {
    return a.move === b.move && a.stage === b.stage && a.formula === b.formula &&
      (a.case || '') === (b.case || '') && (a.slot || '') === (b.slot || '');
  }
  function mapResultToUser(res, external) {
    if (!res.ok || res.solvedAlready) return res;
    var mapped = res.steps.map(mapStepToUser);
    var simple = simplifySteps(mapped);
    var moves = simple.map(function (st) { return st.move; });
    var check = external.clone();
    check.applySequence(moves);
    if (!check.isSolved()) return fail('\u671d\u5411\u6620\u5c04\u540e\u7684\u89e3\u6cd5\u672a\u590d\u539f');
    var out = {
      ok: true,
      moves: moves,
      steps: simple,
      stages: groupStages(simple),
      solvedAlready: false,
      method: res.method || METHOD,
      llPath: res.llPath || '',
      llMoves: (typeof res.llMoves === 'number') ? res.llMoves : null,
      timings: res.timings
    };
    // Boundary contract (Issue #3): expose the pre-simplification steps and
    // the explicit raw -> simplified mapping.  Simplification commutes with
    // the orientation mapping (same-face turns stay same-face, amounts are
    // preserved), so tracing the user-frame raw steps must reproduce `simple`
    // exactly; both sequences must also solve the external cube.  Anything
    // else leaves rawSteps absent and consumers fall back to `steps`.
    var raw = res.rawSteps ? res.rawSteps.map(mapStepToUser) : null;
    if (raw && raw.length) {
      var rawCheck = external.clone();
      rawCheck.applySequence(raw.map(function (st) { return st.move; }));
      var traced = simplifyStepsWithMap(raw);
      var same = traced.steps.length === simple.length;
      for (var i = 0; same && i < simple.length; i++) if (!sameStepMeta(traced.steps[i], simple[i])) same = false;
      if (rawCheck.isSolved() && same) {
        out.rawSteps = raw;
        out.rawStages = groupStages(raw);
        out.stepMap = traced.map;
        out.cancelled = traced.cancelled;
      }
    }
    return out;
  }

  function solve(cubeState) {
    var external;
    try { external = prepareInput(cubeState); }
    catch (e) { return fail('状态载入失败：' + (e && e.message ? e.message : e)); }
    if (!external) return fail('无法识别的魔方状态输入');
    if (external.isSolved()) {
      return {
        ok:true, moves:[], steps:[], stages:[],
        rawSteps:[], rawStages:[], stepMap:[], cancelled:[],
        solvedAlready:true
      };
    }
    var internal = external.reorient(CM.ROT_Z_180);
    var res = solveCanonical(internal);
    return mapResultToUser(res, external);
  }

  var CubeSolverCFOP = {
    solve: solve,
    isSolved: function (cubeState) {
      try {
        var c = (cubeState && typeof cubeState.clone === 'function') ? cubeState : CM.fromState(cubeState);
        return c.isSolved();
      } catch (e) { return false; }
    },
    METHOD: METHOD,
    _llMeta: LL_META,
    _llTables: LL1,
    _simplifyStepsWithMap: simplifyStepsWithMap,
    _fast: {
      applyMove: fastApplyMove,
      applySeq: fastApplySeq,
      clone: fastClone,
      ensureKeys: ensureKeys
    },
    _budgets: BUDGET_PRESETS,
    _setBudget: setBudget,
    _getBudget: getBudget,
    _setProfile: function (on) { PROFILE = !!on; return PROFILE; },
    _cases: {
      f2l: 41,
      ollEdge: 8,
      ollCorner: 27,
      pllCorner: 24,
      pllEdge: 12, // legal even edge permutations once corners are solved
      stages: [STAGE.CROSS].concat(STAGE.F2L, [STAGE.OLL_E, STAGE.OLL_C, STAGE.PLL_C, STAGE.PLL_E])
    }
  };

  root.CubeSolverCFOP = CubeSolverCFOP;
  if (typeof module !== 'undefined') module.exports = { CubeSolverCFOP: root.CubeSolverCFOP };
})(typeof globalThis !== 'undefined' ? globalThis : this);
