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
  function colorNormal(cube, cu, color) {
    if (!cu) return null;
    for (var i = 0; i < cu.stickers.length; i++) {
      if (cu.stickers[i].color === color) return CM.mulVec(cu.rot, cu.stickers[i].local);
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

  function record(cube, moves, stage, formula, steps, caseName) {
    var norm = CM.parseSequence(moves);
    cube.applySequence(norm);
    for (var i = 0; i < norm.length; i++) {
      steps.push({
        move: norm[i],
        stage: stage,
        formula: formula,
        case: caseName || ''
      });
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

  function slotSolved(cube, s) {
    var cu = cube.findCubieByColors(s.corner);
    if (!cu || !samePos(cu.pos, s.cornerHome)) return false;
    if (cube.colorAt(cu, N.D) !== 'D') return false;
    var e = cube.findCubieByColors(s.edge);
    if (!e || !samePos(e.pos, s.edgeHome)) return false;
    if (cube.colorAt(e, s.faces[0].n) !== s.faces[0].c) return false;
    if (cube.colorAt(e, s.faces[1].n) !== s.faces[1].c) return false;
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
    var cu = cube.findCubieByColors(s.corner);
    var e = cube.findCubieByColors(s.edge);
    if (!cu || !e) return -1;
    var cd = colorNormal(cube, cu, 'D');
    var en = colorNormal(cube, e, s.edge[0]);
    if (!cd || !en) return -1;
    var cn = normCode(cd), xn = normCode(en);
    if (cn < 0 || xn < 0) return -1;
    return ((posCode(cu.pos) * 6 + cn) * 27 + posCode(e.pos)) * 6 + xn;
  }

  function ejectSlotFor(cube, targetSlot) {
    var corner = cube.findCubieByColors(targetSlot.corner);
    var edge = cube.findCubieByColors(targetSlot.edge);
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
          var trial = cube.clone();
          record(trial, seq, stage, 'F2L-' + pad2(caseNo) + ' (' + seq.join(' ') + ')', [], 'F2L-' + pad2(caseNo));
          if (slotSolved(trial, s)) {
            var keep = true;
            for (var ki = 0; ki < solvedOrder.length; ki++) if (!slotSolved(trial, SLOTS[solvedOrder[ki]])) keep = false;
            if (!keep) return { ok: false, reason: 'F2L-' + (oi + 1) + ' \u7834\u574f\u4e86\u5df2\u5b8c\u6210\u7684\u69fd\u4f4d' };
            record(cube, seq, stage, 'F2L-' + pad2(caseNo) + ' (' + seq.join(' ') + ')', steps, 'F2L-' + pad2(caseNo));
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
        record(cube, ej.eject, stage, 'F2L \u53d6\u51fa(' + ej.name + ') ' + ej.eject.join(' '), steps, 'F2L \u53d6\u51fa');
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

  function solveF2L(cube, steps) {
    var orders = getF2LOrders();
    var best = null;
    var lastFail = null;
    for (var oi = 0; oi < orders.length; oi++) {
      var cc = cube.clone();
      var ss = [];
      var res = solveF2LOrder(cc, orders[oi], ss);
      if (!res.ok) { lastFail = res; continue; }
      if (!best || ss.length < best.steps.length) best = { steps: ss, cube: cc };
    }
    if (!best) return lastFail || { ok: false, reason: 'F2L \u65e0\u89e3' };
    cube.applySequence(best.steps.map(function (s) { return s.move; }));
    for (var i = 0; i < best.steps.length; i++) steps.push(best.steps[i]);
    if (!allSlotsSolved(cube)) return { ok: false, reason: 'F2L \u56db\u7ec4\u672a\u5168\u90e8\u5b8c\u6210' };
    return { ok: true };
  }

  // ---------------------------------------------------------------------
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

  function edgeMask(cube) {
    var m = 0;
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_EDGE_POS[i]);
      if (cu && cube.colorAt(cu, N.U) === 'U') m |= (1 << i);
    }
    return m;
  }
  function edgeMaskKey(cube) {
    var s = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_EDGE_POS[i]);
      s += (cu && cube.colorAt(cu, N.U) === 'U') ? '1' : '0';
    }
    return s;
  }
  function cornerKey(cube) {
    var out = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_CORNER_POS[i]);
      if (!cu) return null;
      if (cube.colorAt(cu, N.U) === 'U') out += '0';
      else if (cube.colorAt(cu, U_CORNER_SIDES[i][0]) === 'U') out += '1';
      else if (cube.colorAt(cu, U_CORNER_SIDES[i][1]) === 'U') out += '2';
      else return null;
    }
    return out;
  }
  function setIndex(cu, sets) {
    var got = cu.stickers.map(function (s) { return s.color; }).sort().join('');
    for (var i = 0; i < sets.length; i++) {
      if (sets[i].slice().sort().join('') === got) return i;
    }
    return -1;
  }
  function cornerPerm(cube) {
    var out = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_CORNER_POS[i]);
      var idx = cu ? setIndex(cu, U_CORNER_SETS) : -1;
      if (idx < 0) return null;
      out += idx;
    }
    return out;
  }
  function edgePerm(cube) {
    var out = '';
    for (var i = 0; i < 4; i++) {
      var cu = cubieAt(cube, U_EDGE_POS[i]);
      var idx = cu ? setIndex(cu, U_EDGE_SETS) : -1;
      if (idx < 0) return null;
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

  function applyEntry(cube, entry, stage, caseName, steps) {
    if (!entry || !entry.moves) return false;
    record(cube, entry.moves, stage,
      stage + ' ' + caseName + ' \u00b7 ' + (entry.label || ''), steps, caseName);
    return true;
  }

  function solveOLL(cube, steps) {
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

  function solvePLL(cube, steps) {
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
  function simplifySteps(steps) {
    var out = [];
    for (var i = 0; i < steps.length; i++) {
      var cur = steps[i];
      var cp = CM.parseMove(cur.move);
      if (out.length) {
        var prev = out[out.length - 1];
        var pp = CM.parseMove(prev.move);
        if (pp.face === cp.face) {
          var amount = (pp.amount + cp.amount) % 4;
          if (amount === 0) { out.pop(); continue; }
          out[out.length - 1] = {
            move: pp.face + (amount === 1 ? '' : (amount === 2 ? '2' : "'")),
            stage: prev.stage,
            formula: prev.formula,
            case: prev.case || ''
          };
          continue;
        }
      }
      out.push({ move: cp.name, stage: cur.stage, formula: cur.formula, case: cur.case || '' });
    }
    return out;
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
    return { ok: false, moves: [], steps: [], stages: [], reason: reason };
  }

  function prepareInput(cubeState) {
    if (cubeState && typeof cubeState.toState === 'function' && typeof cubeState.clone === 'function') {
      return cubeState.clone();
    }
    if (typeof cubeState === 'string') {
      var c = new CM();
      c.applySequence(cubeState);
      return c;
    }
    if (cubeState && Array.isArray(cubeState.cubies)) return CM.fromState(cubeState);
    return null;
  }

  function solve(cubeState) {
    var cube;
    try {
      cube = prepareInput(cubeState);
    } catch (e) {
      return fail('\u72b6\u6001\u8f7d\u5165\u5931\u8d25\uff1a' + (e && e.message ? e.message : e));
    }
    if (!cube) return fail('\u65e0\u6cd5\u8bc6\u522b\u7684\u9b54\u65b9\u72b6\u6001\u8f93\u5165');
    try {
    if (cube.isSolved()) {
      return { ok: true, moves: [], steps: [], stages: [], solvedAlready: true };
    }
    var original = cube.clone();
    var steps = [];

    if (!LBL || typeof LBL._solveCross !== 'function') {
      return fail('\u767d\u5341\u5b57 BFS \u8868\u4e0d\u53ef\u7528\uff08CubeSolver._solveCross \u672a\u5bfc\u51fa\uff09');
    }
    var crossMoves = LBL._solveCross(cube);
    if (!crossMoves) return fail('\u767d\u5341\u5b57\u72b6\u6001\u4e0d\u5728\u53ef\u8fbe\u8868\u4e2d');
    record(cube, crossMoves, STAGE.CROSS,
      '\u767d\u5341\u5b57 BFS \u6700\u4f18 (' + crossMoves.length + ' \u6b65)', steps, 'Cross');
    if (!crossSolved(cube)) return fail('\u767d\u5341\u5b57\u672a\u5b8c\u6210');

    var f = solveF2L(cube, steps);
    if (!f.ok) return fail(f.reason);

    var o = solveOLL(cube, steps);
    if (!o.ok) return fail(o.reason);

    var p = solvePLL(cube, steps);
    if (!p.ok) return fail(p.reason);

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
      solvedAlready: false,
      method: METHOD
    };
    } catch (e) {
      return fail('\u6c42\u89e3\u5f02\u5e38\uff1a' + (e && e.message ? e.message : e));
    }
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
