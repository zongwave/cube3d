#!/usr/bin/env python3
"""Build the offline single-file Cube3D app from src/*.js and inline CSS."""
from pathlib import Path
import hashlib
import re

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
OUT = ROOT / "index.html"

CSS = r"""
:root {
  --bg: #070b12;
  --panel: rgba(13, 21, 35, 0.82);
  --panel-2: rgba(18, 29, 47, 0.9);
  --line: rgba(120, 160, 210, 0.22);
  --text: #e8eefb;
  --muted: #8ea0bd;
  --accent: #ffd94a;
  --accent-2: #48c6ef;
  --danger: #ff6b6b;
  --good: #42d392;
  --shadow: 0 18px 50px rgba(0, 0, 0, 0.46);
}
* { box-sizing: border-box; }
html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }
body {
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
  user-select: none;
}
#app { position: fixed; inset: 0; overflow: hidden; }
#cubeCanvas {
  position: absolute; inset: 0;
  width: 100%; height: 100%;
  display: block;
  touch-action: none;
  cursor: grab;
}
#cubeCanvas:active { cursor: grabbing; }
.topbar {
  position: absolute; top: 18px; left: 22px; right: 22px;
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px; pointer-events: none; z-index: 5;
}
.brand {
  display: flex; align-items: baseline; gap: 8px;
  font-weight: 800; letter-spacing: 0.12em;
  font-size: 20px; text-shadow: 0 2px 18px rgba(72,198,239,0.25);
}
.brand .logo { color: var(--accent); font-size: 18px; }
.brand .accent { color: var(--accent); }
.brand small {
  color: var(--muted); font-size: 10px; letter-spacing: 0.16em;
  font-weight: 600; margin-left: 6px;
}
.top-actions { display: flex; gap: 8px; pointer-events: auto; flex-wrap: wrap; justify-content: flex-end; }
.btn, .select {
  border: 1px solid var(--line);
  background: linear-gradient(180deg, rgba(28,45,72,0.88), rgba(14,24,40,0.92));
  color: var(--text);
  border-radius: 12px;
  padding: 9px 13px;
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0,0,0,0.22);
  transition: transform .12s ease, border-color .12s ease, background .12s ease, opacity .12s ease;
  white-space: nowrap;
}
.btn:hover, .select:hover { border-color: rgba(255,217,74,0.55); transform: translateY(-1px); }
.btn:active { transform: translateY(0) scale(0.985); }
.btn:disabled { opacity: .36; cursor: not-allowed; transform: none; }
.btn.primary {
  background: linear-gradient(180deg, rgba(255,217,74,0.98), rgba(230,178,18,0.96));
  color: #231b02; border-color: rgba(255,235,150,0.8);
  box-shadow: 0 8px 24px rgba(255,196,30,0.18);
}
.btn.danger { border-color: rgba(255,107,107,0.45); color: #ffb3b3; }
.btn.ghost { background: rgba(10,18,31,0.55); }
.btn.mini { padding: 6px 9px; font-size: 11px; border-radius: 9px; margin-top: 8px; }
.hud-toggle { display: none; }
.hud {
  position: absolute; top: 76px; left: 22px; width: 292px;
  background: var(--panel); border: 1px solid var(--line);
  border-radius: 18px; padding: 14px 14px 13px;
  box-shadow: var(--shadow); backdrop-filter: blur(12px);
  z-index: 4; max-height: calc(100vh - 220px); overflow: auto;
}
.hud-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.hud-head strong { font-size: 13px; letter-spacing: .08em; color: #d7e5fb; }
.pill {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid rgba(66,211,146,0.42);
  color: var(--good); background: rgba(66,211,146,0.08);
  padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
}
.stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.stat {
  background: rgba(6,12,22,0.45); border: 1px solid rgba(120,160,210,0.12);
  border-radius: 12px; padding: 8px 9px; min-width: 0;
}
.stat span { display: block; color: var(--muted); font-size: 10px; letter-spacing: .08em; margin-bottom: 3px; }
.stat strong { font-size: 15px; font-variant-numeric: tabular-nums; letter-spacing: .02em; }
.hud-line { margin-top: 10px; }
.hud-line > span { display: block; color: var(--muted); font-size: 10px; letter-spacing: .08em; margin-bottom: 4px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: 11px; line-height: 1.45; word-break: break-word; }
.scramble { color: #ffdf77; max-height: 58px; overflow: auto; }
.stage-badge {
  position: absolute; top: 20px; left: 50%; transform: translateX(-50%);
  min-width: 280px; max-width: min(620px, calc(100vw - 44px));
  text-align: center; background: rgba(8,14,25,0.72);
  border: 1px solid rgba(255,217,74,0.28);
  border-radius: 14px; padding: 9px 14px; z-index: 4;
  backdrop-filter: blur(10px); box-shadow: 0 12px 32px rgba(0,0,0,0.3);
}
.stage-label { color: var(--muted); font-size: 9px; letter-spacing: .2em; margin-bottom: 2px; }
#stageNow { color: var(--accent); font-weight: 800; font-size: 13px; }
.formula { color: #b9cbe8; font-size: 11px; margin-top: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.progress-wrap {
  position: absolute; left: 50%; bottom: 94px; transform: translateX(-50%);
  width: min(620px, calc(100vw - 44px)); z-index: 4;
  display: flex; align-items: center; gap: 10px;
}
.progress-track {
  flex: 1; height: 7px; border-radius: 999px; overflow: hidden;
  background: rgba(255,255,255,0.08); border: 1px solid rgba(120,160,210,0.14);
}
.progress-bar { width: 0%; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent), var(--accent-2)); transition: width .16s linear; }
.progress-text { width: 54px; text-align: right; color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
"""
CSS += r"""
.controls {
  position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%);
  width: min(980px, calc(100vw - 24px));
  display: flex; align-items: center; justify-content: center; flex-wrap: wrap;
  gap: 8px; padding: 10px 12px;
  background: var(--panel-2); border: 1px solid var(--line);
  border-radius: 18px; box-shadow: var(--shadow); backdrop-filter: blur(12px);
  z-index: 5;
}
.select { appearance: none; padding-right: 28px; background-image: linear-gradient(45deg, transparent 50%, #9fb4d6 50%), linear-gradient(135deg, #9fb4d6 50%, transparent 50%); background-position: calc(100% - 14px) 50%, calc(100% - 9px) 50%; background-size: 5px 5px, 5px 5px; background-repeat: no-repeat; }
.hint {
  position: absolute; left: 50%; bottom: 78px; transform: translateX(-50%);
  color: rgba(174,193,222,0.72); font-size: 10px; letter-spacing: .04em;
  z-index: 3; text-align: center; width: min(760px, calc(100vw - 40px));
  pointer-events: none;
}
.toast {
  position: fixed; left: 50%; bottom: 150px; transform: translateX(-50%) translateY(10px);
  background: rgba(8,14,25,0.94); color: #f3f7ff; border: 1px solid rgba(120,160,210,0.3);
  padding: 10px 16px; border-radius: 12px; font-size: 13px;
  opacity: 0; pointer-events: none; transition: opacity .18s ease, transform .18s ease;
  z-index: 20; box-shadow: var(--shadow); max-width: calc(100vw - 30px);
}
.toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
.hidden { display: none !important; }
.modal {
  position: fixed; inset: 0; z-index: 30;
  background: rgba(2,6,12,0.72); backdrop-filter: blur(7px);
  display: flex; align-items: center; justify-content: center; padding: 18px;
}
.modal-panel {
  width: min(820px, 100%); max-height: min(86vh, 900px); overflow: auto;
  background: linear-gradient(180deg, rgba(18,30,49,0.98), rgba(9,16,28,0.99));
  border: 1px solid rgba(120,160,210,0.28);
  border-radius: 20px; padding: 18px 20px 20px; box-shadow: 0 30px 90px rgba(0,0,0,0.6);
}
.modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.modal-head h2 { margin: 0; font-size: 18px; letter-spacing: .04em; }
.modal h3 { margin: 18px 0 8px; font-size: 13px; color: var(--accent); letter-spacing: .06em; }
.help-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
.help-card { background: rgba(5,10,18,0.45); border: 1px solid rgba(120,160,210,0.14); border-radius: 12px; padding: 10px 12px; }
.help-card b { color: #fff; font-size: 12px; }
.help-card p { margin: 5px 0 0; color: var(--muted); font-size: 11px; line-height: 1.55; }
.help-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.help-table th, .help-table td { border-bottom: 1px solid rgba(120,160,210,0.13); padding: 7px 6px; text-align: left; vertical-align: top; }
.help-table th { color: var(--muted); font-weight: 600; }
.help-table td:first-child { color: #ffdf77; white-space: nowrap; }
.help-table code { color: #c9e6ff; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; }
.muted { color: var(--muted); font-size: 11px; line-height: 1.6; }
.mono.warn { color: #ffb3b3; }
/* 教学面板：阶段 / 目标块 / 公式 / 分组与步骤列表 */
.lesson {
  position: absolute; top: 76px; right: 22px; width: 300px;
  background: var(--panel); border: 1px solid var(--line);
  border-radius: 18px; padding: 13px 13px 12px;
  box-shadow: var(--shadow); backdrop-filter: blur(12px);
  z-index: 4; max-height: calc(100vh - 220px); overflow: auto;
}
.lesson-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.lesson-head strong { font-size: 13px; letter-spacing: .08em; color: #d7e5fb; }
.lesson-phases { display: flex; gap: 6px; margin-bottom: 9px; flex-wrap: wrap; }
.phase-chip {
  display: inline-flex; align-items: center; gap: 5px;
  border: 1px solid rgba(120,160,210,0.18); border-radius: 999px;
  padding: 3px 8px; font-size: 10px; color: var(--muted); background: rgba(6,12,22,0.45);
}
.phase-chip b { font-size: 10px; letter-spacing: .04em; font-weight: 700; color: #cfe0f7; }
.phase-chip i { font-style: normal; font-size: 9px; opacity: .8; }
.phase-chip.active { border-color: rgba(255,217,74,0.65); background: rgba(255,217,74,0.12); color: var(--accent); }
.phase-chip.active b { color: var(--accent); }
.phase-chip.done { border-color: rgba(66,211,146,0.45); color: var(--good); }
.phase-chip.done b { color: var(--good); }
.phase-chip.skip { opacity: .55; }
.lesson-now { background: rgba(6,12,22,0.45); border: 1px solid rgba(120,160,210,0.14); border-radius: 12px; padding: 9px 10px; }
.lesson-title { font-size: 13px; font-weight: 800; color: var(--accent); letter-spacing: .02em; }
.lesson-desc { font-size: 11px; color: #d7e5fb; margin-top: 3px; line-height: 1.5; }
.lesson-target { font-size: 10.5px; color: #9fd8ff; margin-top: 4px; line-height: 1.5; }
.lesson-formula { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px; }
.lesson-formula .tok {
  display: inline-block; padding: 1px 5px; border-radius: 5px; font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background: rgba(120,160,210,0.12); color: #b9cbe8;
}
.lesson-formula .tok.done { background: rgba(66,211,146,0.14); color: var(--good); }
.lesson-formula .tok.cur { background: rgba(255,217,74,0.92); color: #231b02; font-weight: 800; }
.lesson-sub { font-size: 10px; letter-spacing: .12em; color: var(--muted); margin: 9px 0 5px; }
.lesson-groups, .lesson-steps { display: flex; flex-direction: column; gap: 4px; }
.lesson-groups .grp, .lesson-steps .st {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; text-align: left; border: 1px solid rgba(120,160,210,0.14);
  background: rgba(6,12,22,0.45); color: #d7e5fb; border-radius: 9px;
  padding: 5px 8px; font-size: 11px; cursor: pointer; font-family: inherit;
}
.lesson-steps .st { justify-content: flex-start; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.lesson-steps .st i { font-style: normal; font-size: 9.5px; color: var(--muted); }
.lesson-groups .grp:hover, .lesson-steps .st:hover { border-color: rgba(255,217,74,0.55); }
.lesson-groups .grp.active, .lesson-steps .st.active { border-color: rgba(255,217,74,0.7); background: rgba(255,217,74,0.12); color: var(--accent); }
.lesson-groups .grp.done, .lesson-steps .st.done { border-color: rgba(66,211,146,0.35); color: var(--good); }
.lesson-groups .grp-m { font-size: 10px; color: var(--muted); white-space: nowrap; }
.lesson-keys { margin-top: 9px; font-size: 9.5px; color: var(--muted); line-height: 1.5; }
@media (max-width: 1080px) { .lesson { display: none !important; } }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: rgba(130,170,220,0.22); border-radius: 8px; }
@media (max-width: 780px) {
  .topbar { top: 8px; left: 10px; right: 10px; }
  .brand { font-size: 15px; }
  .brand small { display: none; }
  .hud-toggle { display: inline-flex; }
  .hud { top: 58px; left: 10px; right: 10px; width: auto; max-height: 42vh; padding: 11px 12px; }
  .hud.collapsed .hud-details { display: none; }
  .stage-badge { top: auto; bottom: 154px; min-width: 0; width: calc(100vw - 20px); padding: 7px 10px; }
  .progress-wrap { bottom: 112px; width: calc(100vw - 20px); }
  .controls { gap: 6px; padding: 8px; bottom: 8px; border-radius: 15px; }
  .controls .btn, .controls .select { padding: 7px 9px; font-size: 11px; border-radius: 10px; }
  .hint { display: none; }
  .help-grid { grid-template-columns: 1fr; }
  .modal-panel { padding: 14px; }
}
/* 摄像头录入（Issue #4） */
.modal-panel.camera-panel { width: min(900px, 100%); }
.camera-stage {
  position: relative; width: 100%; max-width: 520px; aspect-ratio: 4 / 3;
  margin: 0 auto; background: #05090f; border: 1px solid rgba(120,160,210,0.22);
  border-radius: 14px; overflow: hidden;
}
#cameraVideo { width: 100%; height: 100%; object-fit: contain; background: #05090f; display: block; }
.camera-guide-box {
  position: absolute; left: 50%; top: 50%; width: 62%; aspect-ratio: 1 / 1;
  transform: translate(-50%, -50%); border: 2px dashed rgba(255,217,74,0.85);
  border-radius: 10px; pointer-events: none; box-shadow: 0 0 0 9999px rgba(2,6,12,0.28);
}
.camera-guide-box span {
  position: absolute; left: 50%; bottom: -22px; transform: translateX(-50%);
  color: var(--accent); font-size: 10px; white-space: nowrap;
}
.camera-flash { position: absolute; inset: 0; pointer-events: none; background: #fff; opacity: 0; }
.camera-flash.show { animation: camFlash .3s ease-out; }
.camera-flash.show.fail { background: #ff5a5a; animation: camFlashR .34s ease-out; }
.camera-flash.show.warn { background: #ffd94a; animation: camFlashR .34s ease-out; }
@keyframes camFlash { 0% { opacity: .85; } 100% { opacity: 0; } }
@keyframes camFlashR { 0% { opacity: .55; } 100% { opacity: 0; } }
.camera-guide-box.flash-ok { border-color: var(--good); border-style: solid; box-shadow: 0 0 0 3px rgba(66,211,146,.45), 0 0 0 9999px rgba(2,6,12,.28); }
.camera-guide-box.flash-review { border-color: var(--accent); border-style: solid; box-shadow: 0 0 0 3px rgba(255,217,74,.45), 0 0 0 9999px rgba(2,6,12,.28); }
.camera-guide-box.flash-fail { border-color: var(--danger); border-style: solid; box-shadow: 0 0 0 3px rgba(255,107,107,.45), 0 0 0 9999px rgba(2,6,12,.28); }
.btn.shot-ok { border-color: var(--good); color: #9cf3c9; }
.btn.shot-review { border-color: var(--accent); color: var(--accent); }
.btn.shot-fail { border-color: var(--danger); color: #ffb3b3; }
.camera-guide { margin: 8px 0 4px; font-size: 12px; color: #d7e5fb; line-height: 1.5; text-align: center; }
.camera-status { margin: 6px 0; font-size: 11px; color: var(--muted); line-height: 1.5; min-height: 16px; }
.camera-live { margin: 6px 0 2px; font-size: 12px; color: #d7e5fb; line-height: 1.5; text-align: center; min-height: 16px; }
.camera-live.live-ready { color: var(--good); }
.camera-live.live-warn { color: var(--accent); }
.camera-live.live-bad { color: var(--danger); }
.camera-guide-box.live-ready { border-color: var(--good); border-style: solid; }
.camera-guide-box.live-warn { border-color: var(--accent); }
.camera-guide-box.live-bad { border-color: var(--danger); border-style: solid; }
.camera-faces { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; justify-content: center; }
.cam-chip {
  border: 1px solid rgba(120,160,210,0.22); background: rgba(6,12,22,0.45);
  color: #cfe0f7; border-radius: 999px; padding: 4px 9px; font-size: 11px;
  cursor: pointer; font-family: inherit;
}
.cam-chip.active { border-color: rgba(255,217,74,0.75); background: rgba(255,217,74,0.14); color: var(--accent); }
.cam-chip.done { border-color: rgba(66,211,146,0.5); color: var(--good); }
.cam-chip.warn { border-color: rgba(255,107,107,0.55); color: #ffb3b3; }
.cam-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; width: min(250px, 70vw); margin: 6px auto 8px; }
.cam-cell {
  aspect-ratio: 1 / 1; border-radius: 9px; border: 1px solid rgba(0,0,0,0.35);
  cursor: pointer; font-family: inherit; font-size: 11px; font-weight: 700;
  color: rgba(10,14,20,0.85); display: flex; align-items: center; justify-content: center; padding: 0;
}
.cam-cell.uncertain { border: 2px dashed var(--danger); color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,0.8); }
.cam-cell.centre { box-shadow: inset 0 0 0 2px rgba(255,255,255,0.55); }
.cam-cell.fixed { cursor: default; }
.camera-scheme { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; margin: 8px 0 2px; font-size: 11px; color: #d7e5fb; }
.camera-scheme label { display: inline-flex; align-items: center; gap: 4px; }
.camera-scheme select { background: #0d1522; color: #e8f0ff; border: 1px solid rgba(120,160,210,0.35); border-radius: 7px; padding: 3px 6px; font-family: inherit; font-size: 11px; }
.camera-scheme-info { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 4px 10px; justify-content: center; font-size: 10.5px; color: var(--muted); }
.scheme-head { color: #d7e5fb; }
.scheme-item { display: inline-flex; align-items: center; gap: 4px; }
.scheme-swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; border: 1px solid rgba(0,0,0,0.4); }
.scheme-pending { color: #ffd27a; flex-basis: 100%; text-align: center; }
.cam-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; justify-content: center; }
.cam-warn, .cam-err { font-size: 11px; line-height: 1.55; margin-top: 8px; }
.cam-warn { color: #ffd27a; }
.cam-err { color: var(--danger); }
.camera-help { font-size: 10.5px; color: var(--muted); line-height: 1.65; margin: 10px 0 0; }
/* 上传照片待确认列表（面身份 / 旋转预览） */
.cam-uploads { margin-top: 12px; border-top: 1px solid rgba(120,160,210,0.16); padding-top: 10px; }
.cam-uploads-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.cam-uploads-head strong { font-size: 12px; color: #d7e5fb; letter-spacing: .04em; }
.cam-upload-list { display: flex; flex-direction: column; gap: 8px; }
.upload-item {
  display: flex; gap: 10px; align-items: flex-start;
  background: rgba(5,10,18,0.5); border: 1px solid rgba(120,160,210,0.16);
  border-radius: 12px; padding: 8px 10px;
}
.upload-item.status-ok { border-color: rgba(66,211,146,0.45); }
.upload-item.status-review { border-color: rgba(255,217,74,0.55); }
.upload-item.status-fail { border-color: rgba(255,107,107,0.5); }
.upload-thumb-wrap {
  width: 84px; height: 84px; flex: 0 0 84px; border-radius: 9px; overflow: hidden;
  background: #05090f; display: flex; align-items: center; justify-content: center;
}
.upload-thumb { max-width: 100%; max-height: 100%; transition: transform .15s ease; }
.upload-info { flex: 1; min-width: 0; }
.upload-title { font-size: 11px; color: #d7e5fb; line-height: 1.5; word-break: break-word; }
.upload-title b { color: var(--accent); }
.upload-face-row { display: flex; gap: 4px; flex-wrap: wrap; margin: 5px 0; }
.upload-face-row .cam-chip { padding: 2px 6px; font-size: 10px; }
.upload-grid { display: grid; grid-template-columns: repeat(3, 18px); gap: 2px; margin: 4px 0; }
.mini-cell { width: 18px; height: 18px; border-radius: 3px; border: 1px solid rgba(0,0,0,0.35); display: block; }
.mini-cell.low, .mini-cell.miss { border: 2px dashed var(--danger); }
.upload-actions { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 4px; }
.upload-actions .btn { padding: 4px 8px; font-size: 10.5px; border-radius: 8px; }
.upload-warn { font-size: 10px; color: #ffd27a; margin-top: 4px; line-height: 1.5; }
.upload-warn.err { color: var(--danger); }
@media (max-width: 780px) {
  .camera-faces { gap: 4px; }
  .cam-chip { padding: 3px 7px; font-size: 10px; }
  .cam-actions .btn { padding: 7px 9px; font-size: 11px; }
}
@media (max-width: 460px) {
  .top-actions .btn { padding: 7px 9px; font-size: 11px; }
  .hud .stats { grid-template-columns: 1fr 1fr; }
}
"""
HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cube3D · 浏览器 3D 魔方</title>
<link rel="icon" href="data:,">
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<meta http-equiv="Pragma" content="no-cache">
<meta http-equiv="Expires" content="0">
<meta name="cube3d-build" content="/*__BUILD_ID__*/">
<style>
/*__CSS__*/
</style>
</head>
<body>
<div id="app">
  <canvas id="cubeCanvas" aria-label="3D 魔方画布"></canvas>

  <header class="topbar">
    <div class="brand"><span class="logo">◆</span>CUBE<span class="accent">3D</span><small>OFFLINE SINGLE FILE</small></div>
    <div class="top-actions">
      <button id="hudToggle" class="btn ghost hud-toggle" type="button">信息</button>
      <button id="btnCamera" class="btn ghost" type="button">摄像头录入</button>
      <button id="btnHelp" class="btn ghost" type="button">帮助 H</button>
      <button id="btnSound" class="btn ghost" type="button">音效：开</button>
    </div>
  </header>

  <aside id="hud" class="hud" aria-label="状态面板">
    <div class="hud-head"><strong>状态面板</strong><span class="pill" id="status">已复原</span></div>
    <div class="hud-details">
      <div class="stats">
        <div class="stat"><span>计时</span><strong id="timer">00:00.0</strong></div>
        <div class="stat"><span>步数</span><strong id="moveCount">0</strong></div>
        <div class="stat"><span>最佳时间</span><strong id="bestTime">--:--</strong></div>
        <div class="stat"><span>最少步数</span><strong id="bestMoves">--</strong></div>
      </div>
      <div class="hud-line"><span>最近 8 步</span><div id="recentMoves" class="mono">—</div></div>
      <div class="hud-line"><span>本次解法 / 步数 / 阶段分布</span><div id="solveInfo" class="mono">—</div></div>
      <div id="solveWarn" class="mono warn hidden"></div>
      <div class="hud-line"><span>打乱序列（可复制分享）</span><div id="scrambleText" class="mono scramble">—</div></div>
      <button id="btnCopyScramble" class="btn mini" type="button">复制分享链接</button>
    </div>
  </aside>

  <div id="stageBadge" class="stage-badge hidden">
    <div class="stage-label">当前阶段</div>
    <div id="stageNow"></div>
    <div id="formulaNow" class="formula"></div>
  </div>

  <aside id="lessonPanel" class="lesson hidden" aria-label="CFOP 教学面板">
    <div class="lesson-head"><strong id="lessonHead">CFOP 教学</strong><span id="lessonProgress" class="pill">0 / 0</span></div>
    <div id="lessonPhases" class="lesson-phases"></div>
    <div class="lesson-now">
      <div id="lessonTitle" class="lesson-title">—</div>
      <div id="lessonDesc" class="lesson-desc">—</div>
      <div id="lessonTarget" class="lesson-target"></div>
      <div id="lessonFormula" class="lesson-formula"></div>
    </div>
    <div class="lesson-sub">阶段分组（点击跳转）</div>
    <div id="lessonGroups" class="lesson-groups"></div>
    <div class="lesson-sub">当前组步骤（点击跳转）</div>
    <div id="lessonSteps" class="lesson-steps"></div>
    <div class="lesson-keys">Space 自动演示暂停/继续 · 单步模式 Space / → 下一步 · 上一步 / ← 回退</div>
  </aside>

  <div class="progress-wrap">
    <div class="progress-track"><div id="progressBar" class="progress-bar"></div></div>
    <div id="progressText" class="progress-text">0 / 0</div>
  </div>

  <div class="controls">
    <button id="btnScramble" class="btn primary" type="button">打乱 S</button>
    <button id="btnSolve" class="btn primary" type="button">自动复原</button>
    <button id="btnPause" class="btn" type="button">暂停</button>
    <button id="btnPrevStep" class="btn" type="button">上一步</button>
    <button id="btnStep" class="btn" type="button">单步</button>
    <select id="speedSelect" class="select" aria-label="演示速度">
      <option value="0.25">0.25×</option>
      <option value="0.5">0.5×</option>
      <option value="1" selected>1×</option>
      <option value="2">2×</option>
      <option value="4">4×</option>
    </select>
    <select id="solverSelect" class="select" aria-label="解法选择">
      <option value="CFOP" selected>CFOP（速拧）</option>
      <option value="LBL">LBL（分层法）</option>
    </select>
    <button id="btnUndo" class="btn" type="button">撤销</button>
    <button id="btnRedo" class="btn" type="button">重做</button>
    <button id="btnReset" class="btn danger" type="button">重置</button>
    <button id="btnSkip" class="btn ghost hidden" type="button">跳过动画</button>
  </div>

  <div class="hint">拖拽旋转视角 · 滚轮缩放 · 双击复位 · 点击小面后点弧形箭头转动</div>
  <div id="toast" class="toast"></div>

  <div id="helpModal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="helpTitle">
    <div class="modal-panel">
      <div class="modal-head"><h2 id="helpTitle">操作与求解公式</h2><button id="btnCloseHelp" class="btn ghost" type="button">关闭</button></div>
      <div class="help-grid">
        <div class="help-card"><b>键盘转面</b><p>小写 <code>u d l r f b</code> = 顺时针；<code>Shift + 字母</code> = 逆时针。例：<code>r</code> 是 R，<code>Shift+r</code> 是 R'。</p></div>
        <div class="help-card"><b>视角</b><p>鼠标左键拖拽或单指拖拽旋转；滚轮缩放；双击复位。可选 <code>X/Y/Z</code> 微调视角。</p></div>
        <div class="help-card"><b>鼠标转面</b><p>点击任意小面，该面所属外层层会高亮，并出现两个弧形箭头：顺时针 / 逆时针。点击箭头执行。</p></div>
        <div class="help-card"><b>功能键</b><p><code>S</code> 打乱 · <code>Space</code> 自动演示中暂停/继续、单步模式下执行下一步 · <code>←</code> 上一步 · <code>→</code> 单步 · <code>Backspace</code> 撤销 · <code>H</code> 帮助。</p></div>
        <div class="help-card"><b>摄像头录入</b><p>点「摄像头录入」用 <code>getUserMedia</code> 拍摄魔方六面（需 HTTPS/localhost 且授权摄像头）；自动识别 3×3 贴纸并允许点击格子改色，通过合法性校验后载入 3D 魔方。无摄像头 / 未授权时可用「上传 6 张照片」或「内置模拟样例」；上传照片按中心块自动识面，采用时始终用最新的 U 面白平衡重扫原图，重复面或已采集面不会被批量覆盖（替换已采集面需再次确认）。「确认本面无误」仅表示你已人工逐格核对，不会提高算法置信度。</p></div>
        <div class="help-card"><b>教学演示</b><p>自动复原会分阶段演示 Cross → F2L（按 pair 分组）→ OLL → PLL：右侧教学面板显示当前阶段/组、目标块（高亮要处理的块与槽位）、标准 case 与公式，画布同步逐层动画；可 暂停/继续（<code>Space</code>）、单步（<code>单步</code> / <code>→</code> / 单步模式下 <code>Space</code>）、回退（<code>上一步</code> 或 <code>←</code>），点击分组/步骤可直接跳转。</p></div>
      </div>
      <h3>CFOP 速拧阶段说明（默认）</h3>
      <div class="help-grid">
        <div class="help-card"><b>Cross（十字）</b><p>WCA 白上绿前；求解器内部换算为白底视角，复用 190,080 状态 BFS 表，枚举十字候选并与首组 F2L 联合择优。</p></div>
        <div class="help-card"><b>F2L（前两层）</b><p>角块 + 棱块成对插入 4 个槽位；识别 41 个标准 case，尝试 24 种槽位顺序，并用前两组 F2L 代价筛选十字候选。</p></div>
        <div class="help-card"><b>OLL（顶层朝向）</b><p>1-look 查表并联合选择 AUF；演示仍按棱朝向 / 角朝向拆分显示阶段。</p></div>
        <div class="help-card"><b>PLL（顶层排列）</b><p>1-look 查表并联合选择 AUF；最终输出只含 U/D/L/R/F/B 的 HTM 面转，无宽转或整体转动。</p></div>
      </div>
      <h3>LBL 阶段公式表</h3>
      <table class="help-table">
        <tr><th>阶段</th><th>常用公式 / 做法</th></tr>
        <tr><td>十字(白)</td><td>WCA 白上绿前；求解器内部换算为白底视角，逐条白棱落位。</td></tr>
        <tr><td>第一层角</td><td><code>R U R'</code> · <code>F' U' F</code> · <code>R U2 R' U' R U R'</code>（白面朝上）</td></tr>
        <tr><td>中棱(F2L)</td><td><code>U R U' R' U' F' U F</code> · <code>U' F' U F U R U' R'</code></td></tr>
        <tr><td>顶面十字</td><td><code>F R U R' U' F'</code> 及其逆公式</td></tr>
        <tr><td>顶面朝向(OLL)</td><td><code>Sune: R U R' U R U2 R'</code> · <code>Antisune: R U2 R' U' R U' R'</code></td></tr>
        <tr><td>顶层排列(PLL)</td><td>T 交换、U 棱三循环、角三循环，配合 U 层调整。</td></tr>
      </table>
      <p class="muted">解法选择会保存到 <code>localStorage</code>；CFOP 失败时会自动回落到 LBL 并在状态面板显式提示。URL 参数：<code>?scramble=R%20U%20R'</code> 复现打乱；<code>?moves=...</code> 注入走法；<code>?method=CFOP|LBL</code> 指定解法；<code>?nosound=1</code> 静音。求解器不依赖反转打乱序列。</p>
    </div>
  </div>

  <div id="cameraModal" class="modal hidden" role="dialog" aria-modal="true" aria-labelledby="cameraTitle">
    <div class="modal-panel camera-panel">
      <div class="modal-head"><h2 id="cameraTitle">摄像头录入魔方</h2><button id="btnCameraClose" class="btn ghost" type="button">关闭</button></div>
      <div class="camera-status" id="cameraStatus"></div>
      <div class="camera-stage">
        <video id="cameraVideo" autoplay playsinline muted></video>
        <div class="camera-guide-box" id="cameraGuideBox"><span>把魔方的一个面放进取景框</span></div>
        <div class="camera-flash" id="cameraFlash"></div>
      </div>
      <div class="camera-live" id="cameraLiveStatus"></div>
      <div class="camera-scheme" id="cameraScheme">
        <label>Front（前）<select id="cameraSchemeFront">
          <option value="U">U 白</option>
          <option value="D">D 黄</option>
          <option value="F" selected>F 绿</option>
          <option value="B">B 蓝</option>
          <option value="L">L 橙</option>
          <option value="R">R 红</option>
        </select></label>
        <label>Up（上）<select id="cameraSchemeUp">
          <option value="U" selected>U 白</option>
          <option value="D">D 黄</option>
          <option value="F">F 绿</option>
          <option value="B">B 蓝</option>
          <option value="L">L 橙</option>
          <option value="R">R 红</option>
        </select></label>
        <button id="btnCameraSchemeApply" class="btn mini" type="button">应用方案</button>
        <div class="camera-scheme-info" id="cameraSchemeInfo"></div>
      </div>
      <div class="camera-guide" id="cameraGuide"></div>
      <div class="camera-faces" id="cameraFaces"></div>
      <div class="cam-actions">
        <button id="btnCameraShot" class="btn primary" type="button">拍摄当前面</button>
        <button id="btnCameraAuto" class="btn" type="button">自动拍摄：开</button>
        <button id="btnCameraRetake" class="btn" type="button">重拍当前面</button>
        <button id="btnCameraConfirm" class="btn" type="button">确认本面无误</button>
        <button id="btnCameraAutoRotate" class="btn" type="button">自动校正方向</button>
        <button id="btnCameraSwitch" class="btn" type="button">切换摄像头</button>
        <button id="btnCameraSound" class="btn" type="button">拍摄音：开</button>
        <button id="btnCameraUpload" class="btn" type="button">上传 6 张照片</button>
        <input id="cameraFile" type="file" accept="image/*" multiple hidden>
        <button id="btnCameraDemo" class="btn" type="button">内置模拟样例</button>
        <button id="btnCameraAssemble" class="btn primary" type="button">校验并载入 3D</button>
        <button id="btnCameraConfirmAsIs" class="btn" type="button" hidden>按当前方向确认载入</button>
        <button id="btnCameraReset" class="btn ghost" type="button">清空</button>
      </div>
      <div id="cameraWarnings" class="cam-warn hidden"></div>
      <div id="cameraErrors" class="cam-err hidden"></div>
      <div id="cameraGrid" class="cam-grid"></div>
      <div id="cameraUploads" class="cam-uploads hidden">
        <div class="cam-uploads-head">
          <strong>待确认的上传照片（面身份 / 旋转 / 预览）</strong>
          <button id="btnCameraAcceptAll" class="btn mini" type="button">全部采用</button>
        </div>
        <div id="cameraUploadList" class="cam-upload-list"></div>
      </div>
      <p class="camera-help">扫描前可在「配色方案」选择 <b>Front（前）</b> 与 <b>Up（上）</b> 中心颜色（默认 Front=F 绿 / Up=U 白，即 WCA 白上绿前；两者必须不同且相邻，采用内置标准配色 U-D / F-B / L-R 右手系推导其余四个中心），点「应用方案」后上方显示六面槽位↔中心色映射；六面网格的中心格由方案自动填充并固定，不参与识别置信度、不确定标记与手动改色（上传照片预览仍按视觉中心识别并保留中心不一致告警）。按 <b>上 U 白 → 下 D 黄 → 前 F 绿 → 后 B 蓝 → 左 L 橙 → 右 R 红</b> 槽位顺序依次展示魔方：上/下槽位（U/D 面）让 Front 中心色朝上，四个侧槽位让 Up 中心色朝上（默认即 U/D 面绿色朝上、F/B/L/R 面白色朝上）。更换 Front/Up 时若已有扫描数据会先提示、再次确认后才清空旧数据并应用，不会静默重映射。识别结果里不确定的格子会标红框，点击格子可循环改色（空 → U → D → F → B → L → R → 空）。<b>整面自动通过要求九格都识别且置信度达标（≥ 45%）</b>；若有格子置信度不足，本面会停在「需人工确认」状态并高亮，需点击「确认本面无误」或改色后才能继续，未确认的面不能载入。六面齐备后点「校验并载入 3D」，通过颜色数量 / 中心块 / 块身份 / 角扭转 / 棱翻转 / 奇偶校验后写入 3D 魔方，随后可直接「自动复原」。上传照片不再依赖选图顺序：每张照片会按<b>中心块颜色自动识别面身份</b>并进入「待确认的上传照片」列表，显示照片预览（旋转会同步旋转缩略图）、识别出的面与 3×3 预览；可点「旋转 90°」校正拍摄方向、点 U/D/F/B/L/R 改选面身份（中心块与所选面不一致会标出警告），核对后点「采用此照片」或「全部采用」写入对应面。采用时会按当前最新 U 面白平衡对原始帧重新完整扫描；采用 U 面得到白平衡后会重算待采用照片并同步已采用的上传面；「全部采用」会跳过重复面或已采集面并提示原因，单张替换已采集面需再点一次确认，避免静默覆盖（采用后同样走三态判定 / 确认本面无误 / 合法性校验流程）。「确认本面无误」仅表示你已人工逐格核对，不会提高算法置信度。每次成功采集会短暂闪白、取景框高亮、拍摄按钮短暂变为「✓ 已采集」并播放短促快门音（「拍摄音」按钮可开关；无 Audio 或被浏览器自动播放限制拒绝时静默降级，视觉反馈仍然生效）；需确认或采集失败时不播放成功快门音并显示原因。若某一面颜色正确但面内方向不确定，可选中该面点「自动校正方向」：对 0°/90°/180°/270° 四种面内旋转逐一做完整合法性校验（颜色数量、中心、块身份/唯一性、角扭转、棱翻转、奇偶与 Cubie 重建），唯一合法才自动采用并提示，多个合法会明确提示歧义要求手动确认，绝不任意挑选。无摄像头或未授权时可用「内置模拟样例」体验完整流程（离线合成图像，非真实摄像头画面）。 <b>自动拍摄（Issue #7）</b>：开启后实时分析预览画面（同一取景框口径下的面检测、大小/居中/透视、清晰度、曝光、反光与遮挡），状态条依次提示「寻找魔方 / 靠近 / 居中 / 保持稳定 / 光线太暗 / 反光过强 / 可拍摄」；连续稳定就绪若干帧（默认 6 帧）后自动在触发点附近短 burst 取帧并按质量分选最佳一帧（不平均不同帧），再走同一套三态置信度与合法性校验。低质量帧不会写入六面结果并给出重拍原因；同一面采集成功后锁定并自动切到下一面，移开目标或切换面后重新进入待拍；可点「自动拍摄：开/关」关闭后改用「拍摄当前面」手动拍摄（手动为恢复入口）。</p>
    </div>
  </div>
</div>

<script>
/*__MODEL__*/
</script>
<script>
/*__SCRAMBLE__*/
</script>
<script>
/*__SOLVER__*/
</script>
<script>
/*__SOLVER_CFOP__*/
</script>
<script>
/*__LESSON__*/
</script>
<script>
/*__CAMERA__*/
</script>
<script>
/*__RENDER__*/
</script>
<script>
/*__APP__*/
</script>
</body>
</html>
"""


def strip_full_line_comments(text: str) -> str:
    # Keep the single-file product compact: drop full-line // comments, full
    # /* ... */ comment blocks and blank lines (inline code/comments and all
    # string literals are kept verbatim).
    out = []
    in_block = False
    for line in text.split("\n"):
        st = line.strip()
        if in_block:
            if "*/" in st:
                in_block = False
            continue
        if st.startswith("/*"):
            if "*/" not in st:
                in_block = True
            continue
        if not st or st.startswith("//"):
            continue
        # Leading/trailing whitespace is not significant in the bundled JS
        # (no template literals); drop it to keep the single file compact.
        out.append(st)
    return "\n".join(out) + "\n"


def read_source(name: str) -> str:
    text = (SRC / name).read_text(encoding="utf-8")
    text = re.sub(r"/\* NODE_ONLY_START \*/.*?/\* NODE_ONLY_END \*/", "", text, flags=re.S)
    return strip_full_line_comments(text)


def main() -> None:
    model = read_source("model.js")
    solver = read_source("solver.js")
    solver_cfop = read_source("solver_cfop.js")
    lesson = read_source("lesson.js")
    camera = read_source("camera.js")
    scramble = read_source("scramble.js")
    render = read_source("render.js")
    app = read_source("app.js")
    html = HTML.replace("/*__CSS__*/", CSS)
    html = html.replace("/*__MODEL__*/", model)
    html = html.replace("/*__SOLVER__*/", solver)
    html = html.replace("/*__SOLVER_CFOP__*/", solver_cfop)
    html = html.replace("/*__LESSON__*/", lesson)
    html = html.replace("/*__CAMERA__*/", camera)
    html = html.replace("/*__SCRAMBLE__*/", scramble)
    html = html.replace("/*__RENDER__*/", render)
    html = html.replace("/*__APP__*/", app)
    # Deterministic build stamp: first 12 hex chars of the SHA-256 of the
    # assembled page while the stamp itself is still the placeholder.  Same
    # sources -> same id, so `python3 tools/build.py && git diff --exit-code
    # index.html` stays clean, and the deployed page can be verified against
    # the repo content (tests/deploy.test.js recomputes it).
    build_id = hashlib.sha256(html.encode("utf-8")).hexdigest()[:12]
    html = html.replace("/*__BUILD_ID__*/", build_id)
    for bad in ("import ", "require("):
        if bad in html:
            raise SystemExit("build failed: forbidden browser-side token: " + bad)
    with OUT.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(html)
    print("built:", OUT)
    print("bytes:", OUT.stat().st_size)
    print("lines:", len(html.splitlines()))
    print("CubeModel occurrences:", html.count("CubeModel"))
    print("forbidden import/require: none")
    print("build id:", build_id)


if __name__ == "__main__":
    main()
