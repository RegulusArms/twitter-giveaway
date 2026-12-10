(function (root) {
  const GW = (root.GW = root.GW || {});
  GW.CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.panel {
  width: 372px; max-height: calc(100vh - 24px); display: flex; flex-direction: column;
  background: #15181c; color: #e7e9ea; border: 1px solid #2f3336; border-radius: 16px;
  box-shadow: 0 10px 40px rgba(0,0,0,.55);
  font: 13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  overflow: hidden;
}
header { display: flex; align-items: center; gap: 6px; padding: 10px 12px 10px 16px; border-bottom: 1px solid #2f3336; cursor: move; user-select: none; }
.title { flex: 1; font-weight: 800; font-size: 15px; }
.body { overflow: auto; padding: 0 16px 12px; }
.panel.min .body { display: none; }
.panel.min header { border-bottom: 0; }
section, details { border-bottom: 1px solid #2f3336; padding: 12px 0; }
section:last-child { border-bottom: 0; }
h3, summary { margin: 0 0 8px; font-size: 11px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: #71767b; }
summary { cursor: pointer; margin: 0; list-style: none; }
summary::after { content: ' ▸'; }
details[open] summary::after { content: ' ▾'; }
details[open] summary { margin-bottom: 4px; }
button {
  font: inherit; font-weight: 700; color: #e7e9ea; background: transparent; border: 1px solid #536471;
  border-radius: 999px; padding: 5px 12px; cursor: pointer; white-space: nowrap;
}
button:hover:not(:disabled) { background: rgba(231,233,234,.08); }
button.primary { background: #1d9bf0; border-color: #1d9bf0; color: #fff; }
button.primary:hover:not(:disabled) { background: #1a8cd8; }
button.danger { border-color: #67070f; color: #f4212e; }
button.wide { width: 100%; margin-top: 10px; padding: 9px 12px; font-size: 14px; }
button.icon { border: 0; padding: 4px 8px; font-size: 15px; color: #71767b; }
button:disabled { opacity: .4; cursor: default; }
.row { display: flex; gap: 8px; align-items: center; }
.row.end { justify-content: flex-end; }
.grow { flex: 1; min-width: 0; }
.muted { color: #71767b; }
.small { font-size: 12px; }
.warn { color: #ffd400; }
.target { display: flex; gap: 10px; align-items: flex-start; }
.target .txt { color: #b0b4b8; font-size: 12px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
a { color: #1d9bf0; text-decoration: none; }
a:hover { text-decoration: underline; }
.src { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; padding: 3px 0; }
.src.off .name { color: #71767b; }
.src .n { color: #71767b; font-variant-numeric: tabular-nums; font-size: 12px; text-align: right; }
.src button { padding: 3px 10px; font-size: 12px; }
.status { margin-top: 8px; font-size: 12px; color: #71767b; min-height: 17px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 10px; }
.full { grid-column: 1 / -1; }
.sub { grid-column: 1 / -1; margin: 12px 0 2px; font-size: 11px; font-weight: 800; letter-spacing: .07em; text-transform: uppercase; color: #536471; }
label { display: block; margin: 5px 0; }
label > span { display: block; font-size: 12px; color: #8b98a5; margin-bottom: 3px; }
label.chk { display: flex; align-items: center; gap: 8px; }
label.chk.indent { margin-left: 24px; font-size: 12px; color: #b0b4b8; }
input, select, textarea {
  font: inherit; color: #e7e9ea; background: #000; border: 1px solid #333639; border-radius: 8px;
  padding: 6px 8px; width: 100%;
}
textarea { resize: vertical; min-height: 34px; }
input:focus, select:focus, textarea:focus { outline: none; border-color: #1d9bf0; }
input[type=checkbox] { width: 16px; height: 16px; margin: 0; accent-color: #1d9bf0; flex: none; }
.hint { font-size: 11px; color: #71767b; margin: 2px 0 4px; }
.stats { display: flex; align-items: baseline; gap: 8px; }
.big { font-size: 24px; font-weight: 800; font-variant-numeric: tabular-nums; }
.chips { margin-top: 6px; }
.chips span { display: inline-block; background: #202327; color: #b0b4b8; border-radius: 999px; padding: 2px 8px; margin: 2px 4px 2px 0; font-size: 11px; }
.draw { margin-top: 10px; }
.draw input { width: 64px; }
.winner { display: flex; gap: 10px; align-items: center; padding: 10px; margin-top: 8px; border: 1px solid #2f3336; border-radius: 12px; background: #0f1215; }
.winner img, .winner .ph { width: 42px; height: 42px; border-radius: 50%; flex: none; background: #2f3336; }
.winner .meta { flex: 1; min-width: 0; }
.winner .h { font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.winner .d { font-size: 12px; color: #71767b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.winner .q { font-size: 12px; color: #b0b4b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.winner button { padding: 3px 10px; font-size: 12px; }
.roll { text-align: center; padding: 18px 0; font-size: 20px; font-weight: 800; color: #1d9bf0; }
footer { display: flex; gap: 8px; padding-top: 12px; }
`;
  if (typeof module !== 'undefined') module.exports = GW;
})(typeof globalThis !== 'undefined' ? globalThis : this);
