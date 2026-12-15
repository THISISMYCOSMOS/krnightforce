const pptxgen = require('pptxgenjs');
const path = require('path');
const A = f => path.join(__dirname, 'a', f);
const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5
pres.title = 'Midnight Proof Kit';
pres.theme = { headFontFace: 'Pretendard', bodyFontFace: 'Pretendard' };

// Midnight brand hub: Black 0A0A0A, White FFFFFF, Blue 0000FE, font Outfit (latin)
const BLK = '0A0A0A', WH = 'FFFFFF', BLUE = '0000FE', TINT = '7B7BFF', RED = 'FF6B6B';
const OUT = 'Outfit', KR = 'Pretendard', MONO = 'Consolas';
// four sizes only
const S72 = 72, S40 = 40, S20 = 20, S14 = 14;
const L = 0.75, CW = 11.83;

for (const bg of ['bg-tr', 'bg-bl', 'bg-cover', 'bg-red']) {
  pres.defineSlideMaster({ title: bg, background: { path: A(bg + '.png') },
    objects: [
      { placeholder: { options: { name: 'kicker', type: 'body', x: L, y: 0.55, w: CW, h: 0.35, fontFace: 'Outfit SemiBold', fontSize: S14, color: bg === 'bg-red' ? RED : TINT, bold: false, charSpacing: 3, margin: 0, valign: 'middle', align: 'center' }, text: '' } },
      { placeholder: { options: { name: 'title', type: 'title', x: L, y: 0.95, w: CW, h: 0.85, fontFace: 'Pretendard SemiBold', fontSize: S40, color: WH, bold: false, margin: 0, valign: 'middle', align: 'center' }, text: '' } },
    ] });
}

function slide(bg, kicker, title, notes) {
  const s = pres.addSlide({ masterName: bg });
  if (kicker) s.addText(kicker, { placeholder: 'kicker' });
  if (title) s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}
// title runs: [['plain'], ['accent', true]]
const T = (parts, accent = TINT) => parts.map(([t, a]) => ({ text: t, options: a ? { color: accent } : {} }));
function wt(o, big) { // bold -> lighter static weights (v16)
  if (!o || !o.bold) return o;
  const f = o.fontFace || KR, sz = o.fontSize || S20;
  o = Object.assign({}, o, { bold: false });
  if (f === OUT) o.fontFace = 'Outfit SemiBold';
  else if (f === KR) o.fontFace = 'Pretendard SemiBold';
  return o;
}
function txt(s, text, o) {
  const base = Object.assign({ isTextBox: true, margin: 0, fontFace: KR, fontSize: S20, color: WH, valign: 'top' }, o);
  if (Array.isArray(text)) text = text.map(r => ({ text: r.text, options: r.options && r.options.bold ? wt(Object.assign({ fontFace: base.fontFace, fontSize: base.fontSize }, r.options)) : r.options }));
  s.addText(text, wt(base));
}
function logo(s) { s.addImage({ path: A('logo-white.png'), x: 11.38, y: 0.58, w: 1.2, h: 0.27 }); }
function card(s, x, y, w, h, opt = {}) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08,
    fill: opt.fill ? { color: opt.fill } : { color: WH, transparency: 94 },
    line: opt.fill ? { color: opt.fill, width: 0.75 } : { color: WH, transparency: 85, width: 0.75 } });
}
function num(s, n, x, y, color = TINT) { txt(s, n, { x, y, w: 1, h: 0.3, fontFace: OUT, fontSize: S14, bold: true, color }); }
function rule(s, x, y, w, hl) { s.addShape(pres.shapes.LINE, { x, y, w, h: 0, line: hl ? { color: BLUE, width: 2.25 } : { color: WH, transparency: 75, width: 0.75 } }); }
function chip(s, t, x, y, w, filled) {
  s.addShape(pres.shapes.RECTANGLE, { x, y, w, h: 0.55, fill: filled ? { color: BLUE } : { color: BLK, transparency: 100 }, line: { color: filled ? BLUE : WH, width: 1, dashType: filled ? 'solid' : 'solid' } });
  txt(s, t, { x, y, w, h: 0.55, align: 'center', valign: 'middle' });
}
function srow(s, y, label, text, extra, noRule, labelFont) {
  if (!noRule) rule(s, 2.97, y, 7.4, false);
  txt(s, label, { x: 2.97, y: y + 0.2, w: 7.4, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center', fontFace: labelFont || KR });
  txt(s, text, { x: 2.97, y: y + 0.52, w: 7.4, h: 0.45, align: 'center' });
  if (extra) txt(s, extra, { x: 2.97, y: y + 0.97, w: 7.4, h: 0.3, fontSize: S14, color: RED, align: 'center' });
}
function caption(s, t) { s.addNotes('\n\n[Moved from the slide] ' + t.replace(/\n/g, ' · ')); } // v19: no small footnotes on slides

// 1 cover — Countersign cover: logo top-left, two-tone headline left, product visual right
{
  const s = pres.addSlide({ masterName: 'bg-cover' });
  txt(s, 'Midnight', { x: L, y: 2.0, w: 6.2, h: 1.1, fontFace: OUT, fontSize: S72, bold: true, valign: 'middle' });
  txt(s, 'Proof Kit', { x: L, y: 3.0, w: 6.2, h: 1.1, fontFace: OUT, fontSize: S72, bold: true, color: TINT, valign: 'middle' });
  txt(s, 'Privacy design and run checks for Midnight apps', { x: L, y: 4.35, w: 6.2, h: 0.45 });
  txt(s, 'Claude Code plugin', { x: L, y: 4.85, w: 6.2, h: 0.35, fontSize: S14, color: TINT, bold: true });
  txt(s, 'KR Nightforce Cohort 2 Wrap-up · thimyco', { x: L, y: 6.6, w: 6.2, h: 0.35, fontSize: S14 });
  s.addImage({ path: A('cover-chips1.png'), x: 6.75, y: 3.0, w: 5.85, h: 5.85 * 210 / 1100 });
  logo(s);
  s.addNotes('This is Midnight Proof Kit, a Claude Code plugin. It shows the privacy spec you set during planning as a map, and compares it with the results of actually running the contract. On the right is part of a real map screen (map labels translated into English for this deck; the map UI itself is in Korean).');
}

// 2 background — three value positions
{
  const s = slide('bg-tr', 'BACKGROUND', 'Disclosure per Value',
    'Even with zero-knowledge proofs, the developer still has to decide what to disclose. Proof Kit places each value in one of three positions. A private value can also be an input to a proof, so these three are Proof Kit\'s classification, not a structure Midnight enforces.');
  txt(s, 'Even with ZK proofs, the developer decides what to disclose', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const cs = [
    ['01', 'Only on my device', 'Chain: not visible', 'e.g. actual trade count, rating', false],
    ['02', 'Prove only the condition', 'Chain: whether it\'s met', 'e.g. 20+ trades, rating 4.5+', true],
    ['03', 'Public on chain', 'Chain: the value itself', 'e.g. winning bid in an open auction', false]];
  const w = (CW - 0.8) / 3;
  cs.forEach(([n, a, b, c, hl], i) => {
    const x = L + i * (w + 0.4), y = 3.2;
    rule(s, x, y, w, hl);
    txt(s, a, { x, y: y + 0.35, w, h: 0.5, bold: true, color: hl ? TINT : WH, align: 'center' });
    txt(s, b, { x, y: y + 1.0, w, h: 0.5, align: 'center' });
    txt(s, c, { x, y: y + 1.9, w, h: 0.4, fontSize: S14, align: 'center' });
  });
}

// 3 drivacy
{
  const s = slide('bg-bl', 'LESSON · DRIVACY', 'What drivacy Missed',
    'drivacy was my first Midnight app. I planned it to keep driving records private and send only a driving score to the insurer. The problem was not the code but what the plan never decided. Proof Kit now asks about all three as planning questions. The third question (who benefits from this hiding?) came from the drivacy experience.');
  txt(s, 'My first Midnight app: driving records stay private, the insurer gets only a score', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const rows = [['Who vouches', 'Never decided who vouches for the driving records', null],
    ['Disclosure scope', 'Per-subscriber contracts revealed trip counts and times', null],
    ['Who benefits from privacy', 'Only the subscriber benefited', null]];
  rows.forEach(([a, b, q], i) => srow(s, 3.0 + i * 1.2, a, b, q));
}

// 4 flow
{
  const s = slide('bg-tr', 'PROOF KIT', T([['Plan → Map → '], ['Run Check', 1]]),
    'All three steps use the same privacy spec. You write the spec through conversation, a script reads the spec and draws the map (if there is no map, run /proof:map; the hook that redraws it automatically on spec save has not yet been confirmed in a real session), and once there is a contract, it runs locally and the comparison with the spec appears on the same map.');
  const cs = [['01', 'Planning chat', '/proof:spec', 'Decide what each value reveals, save it to the spec'],
    ['02', 'Privacy map', 'privacy-map.html', 'Reads the spec and draws the map'],
    ['03', 'Run check', null, 'Runs the contract locally and compares it with the spec']];
  const gap = 0.6, w = (CW - 2 * gap) / 3;
  cs.forEach(([n, a, code, b], i) => {
    const x = L + i * (w + gap), y = 2.9;
    rule(s, x, y, w, i === 2);
    txt(s, n, { x, y: y + 0.3, w, h: 0.3, fontFace: OUT, fontSize: S14, bold: true, color: TINT, align: 'center' });
    txt(s, a, { x, y: y + 0.75, w, h: 0.5, bold: true, color: i === 2 ? TINT : WH, align: 'center' });
    if (code) txt(s, code, { x, y: y + 1.3, w, h: 0.4, fontFace: MONO, fontSize: S14, align: 'center' });
    txt(s, b, { x: x + 0.1, y: y + 1.85, w: w - 0.2, h: 1.0, align: 'center' });
    if (i < 2) txt(s, '→', { x: x + w, y: y + 0.72, w: gap, h: 0.55, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  });
  caption(s, 'Privacy spec = a file recording where each value goes and why (privacy-spec.json) · all three steps run within one Claude Code session', 6.3);
}

// 5 example
{
  const s = slide('bg-bl', 'EXAMPLE', 'Marketplace Seller Badge',
    'A seller badge that hides trade history and proves only that conditions are met. Start with one line, and Proof Kit restates the app in one sentence, saves a draft spec, and asks one question.');
  txt(s, 'First input', { x: L, y: 2.2, w: CW, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
  txt(s, '/proof:spec Add a seller trust badge to my used-goods app. Hide the trade history,\njust prove things like “20+ trades, rating 4.5+”.', { x: 1.17, y: 2.6, w: 11, h: 0.95, align: 'center', lineSpacingMultiple: 1.3 });
  [['Conditions to prove', 1.42, ['20+ trades', 'Rating 4.5+'], true], ['Raw values to hide', 6.92, ['Actual trades', 'Actual rating'], false]].forEach(([lab, gx, cs, f]) => {
    txt(s, lab, { x: gx, y: 4.2, w: 5.0, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    chip(s, cs[0], gx, 4.65, 2.4, f); chip(s, cs[1], gx + 2.6, 4.65, 2.4, f);
  });
}

// 6 questions
{
  const s = slide('bg-tr', 'PLANNING', 'Privacy Design Questions',
    'It asks about one item at a time and writes each answer into the spec. Who vouches and disclosure scope are the two things drivacy never decided. When a request conflicts with the spec already set, it does not change the contract right away; it first shows the conflict on the map. There is no evidence yet that asking one at a time is better (slide 12).');
  txt(s, 'One question at a time, each answer saved to the spec', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const rows = [['Who vouches', 'Who vouches for the trade count and rating?'],
    ['Disclosure scope', 'What do buyers and the chain see?'],
    ['Lifecycle', 'What happens to existing badges if the phone is lost?'],
    ['Who benefits', 'Who benefits from keeping this hidden?']];
  rows.forEach(([d, q], i) => srow(s, 2.85 + i * 0.97, d, q));
}

// 7 demo
{
  const s = pres.addSlide({ masterName: 'bg-cover' });
  txt(s, 'DEMO', { x: L, y: 0.55, w: CW, h: 0.35, fontFace: OUT, fontSize: S14, bold: true, color: TINT, charSpacing: 3, valign: 'middle', align: 'center' });
  txt(s, 'Seller Badge Demo', { x: L, y: 0.95, w: CW, h: 0.85, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
  txt(s, '2-min recording · English narration', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  const lines = ['Describe the app in one line, get a spec and a map', 'Contract breaks the spec: a red cell on the map', 'Fix the contract and re-check: 0 values off spec'];
  lines.forEach((t, i) => srow(s, 2.75 + i * 0.95, '0' + (i + 1), t, null, true, OUT));
  rule(s, 2.97, 5.75, 7.4, false);
  txt(s, 'Full video', { x: L, y: 5.95, w: CW, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
  txt(s, [{ text: 'github.com/THISISMYCOSMOS/krnightforce · top of README', options: { hyperlink: { url: 'https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/media/proofkit-demo.mp4' }, color: WH } }], { x: L, y: 6.3, w: CW, h: 0.45, align: 'center' });
  s.addNotes('2-minute recording (English narration and captions). It starts from a one-line description of the seller badge app. When the contract discloses the trade count against the spec, the Stop hook runs it and a red cell appears on the map; after the contract is fixed, it re-checks and no value is off spec any more. Video: https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/media/proofkit-demo.mp4');
}

// 8 map before
{
  const s = slide('bg-tr', 'MAP · BEFORE', T([['Unplaced '], ['5', 1]]),
    'This is the map right after the first reply (chat screen from Dec 9; the current version fills in recommended positions in the first reply). Five values not yet placed sit in dashed cells on the boundary line. "Unplaced" is the map\'s own label ("위치 미정" in the Korean UI; map labels on these slides are translated).');
  const w = 8.7, h = w * 896 / 2176;
  s.addImage({ path: A('map-before.png'), x: L, y: 2.1, w, h });
  txt(s, [{ text: 'Dashed cell', options: { bold: true, breakLine: true } }, { text: 'Value not yet placed', options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
    { text: 'Blue vertical line', options: { bold: true, breakLine: true } }, { text: 'Left: my device, inside the proof', options: { breakLine: true } }, { text: 'Right: public chain record', options: {} }],
    { x: L + w + 0.35, y: 2.71, w: CW - w - 0.35, h: 3.5 });
}

// 9 map after
{
  const s = slide('bg-tr', 'MAP · AFTER', T([['Unplaced 5 → '], ['1', 1]]),
    'This is the map after answering the questions. Trade count and rating are private; only the condition that the threshold was met stays on chain. A script draws the map from the spec with no AI call, so the same spec always gives the same layout.');
  const w = 8.7, h = w * 1005 / 2176;
  s.addImage({ path: A('map-after.png'), x: L, y: 2.1, w, h });
  txt(s, [{ text: 'Private', options: { bold: true, breakLine: true } }, { text: 'Actual trade count, rating', options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
    { text: 'Chain', options: { bold: true, breakLine: true } }, { text: 'Only whether the threshold is met', options: { breakLine: true } }, { text: ' ', options: { breakLine: true } },
    { text: 'New value', options: { bold: true, breakLine: true } }, { text: 'Operator secret key added', options: {} }],
    { x: L + w + 0.35, y: 2.77, w: CW - w - 0.35, h: 3.8 });
  caption(s, 'Rating is stored as an integer ×10 (45 = 4.5) · the “No step assigned” row is separate from Unplaced', 6.5);
}

// 10 run check
{
  const s = slide('bg-bl', 'RUN CHECK', 'Change One Private Input',
    'This is the main run check (exposure). Keep every other input the same, change one private input, run several times, and compare the ledger records on chain. If the records differ but the spec allows that disclosure, it does not count as a failure. For example, trade counts of 25 and 30 are both 20 or more, so the condition result should be the same; if the ledger records differ, the hidden actual number has leaked (illustrative example). The other checks are recovery, path, split witness, and Merkle path. Verdicts come from execution results only; no LLM makes the call.');
  txt(s, 'Change one private input, keep the rest the same', { x: L, y: 2.15, w: CW, h: 0.4, fontSize: S14, color: TINT, bold: true, align: 'center' });
  const y0 = 2.7, rh = 0.6;
  txt(s, 'Private input = value A', { x: L + 0.57, y: y0, w: 3.2, h: rh, valign: 'middle', align: 'right' });
  txt(s, 'Private input = value B', { x: L + 0.57, y: y0 + 0.85, w: 3.2, h: rh, valign: 'middle', align: 'right' });
  txt(s, '→', { x: L + 3.97, y: y0, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  txt(s, '→', { x: L + 3.97, y: y0 + 0.85, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  s.addShape(pres.shapes.RECTANGLE, { x: L + 4.67, y: y0, w: 2.6, h: 0.85 + rh, fill: { color: BLUE }, line: { color: BLUE } });
  txt(s, 'Run contract', { x: L + 4.67, y: y0, w: 2.6, h: 0.85 + rh, align: 'center', valign: 'middle', bold: true });
  txt(s, '→', { x: L + 7.27, y: y0, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  txt(s, '→', { x: L + 7.27, y: y0 + 0.85, w: 0.7, h: rh, align: 'center', valign: 'middle', fontFace: OUT, color: TINT });
  txt(s, 'Chain record A', { x: L + 8.07, y: y0, w: 3, h: rh, valign: 'middle' });
  txt(s, 'Chain record B', { x: L + 8.07, y: y0 + 0.85, w: 3, h: rh, valign: 'middle' });
  txt(s, [{ text: 'Records differ and the spec doesn\'t allow it  →  ', options: {} }, { text: 'Exposed', options: { color: RED, bold: true } }],
    { x: L, y: 4.6, w: CW, h: 0.5, align: 'center' });
  const w2 = (CW - 0.4) / 2;
  [['Verdict', 'Based on execution only, no LLM judgment'], ['Pass', 'Passed all 5 checks, not a guarantee of safety']].forEach(([a, b], i) => {
    const x = L + i * (w2 + 0.4);
    rule(s, x, 5.55, w2, false);
    txt(s, a, { x, y: 5.75, w: w2, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    txt(s, b, { x, y: 6.1, w: w2, h: 0.45, align: 'center' });
  });
}

// 11 ticket finding (red glow like Countersign "refused")
{
  const s = slide('bg-red', 'RESULT', T([['Seat Number '], ['Exposed', 1]], RED),
    'A test case: a ticket contract written by Claude without Proof Kit, with the spec "seat number only for gate staff" attached afterwards, run 266 times locally. This is not a real service incident. The seat number that was meant to be hidden stayed in the chain record in plaintext, and the map shows the spec, the actual result, and a fix request together.');
  const w = CW, h = w * 710 / 2176;
  txt(s, 'Test ticket contract · 266 local runs', { x: L, y: 2.15, w: CW, h: 0.45, align: 'center' });
  s.addImage({ path: A('ticket.png'), x: L, y: 2.75, w, h });
  caption(s, 'Test ticket contract · spec attached afterwards, 266 runs · map labels translated from the Korean UI', 6.3);
}

// 12 planning measure — Countersign big-number cards
{
  const s = slide('bg-tr', 'MEASURE · PLANNING', T([['Planning Chat: '], ['No Evidence It Helps', 1]]),
    'It kept to asking one question at a time, but Claude alone covered more of the required design items. Both chats were cut off at the 4th reply, and asking one at a time covered fewer items in the same number of turns. Longer chats were not measured. These results are from the Dec 10 skill version; later skill changes were not re-measured.');
  const cols = [L, L + 5.65, L + 6.95, L + 8.35];
  const hy = 2.15;
  txt(s, 'Metric', { x: cols[0], y: hy, w: 5, h: 0.35, fontSize: S14, bold: true });
  txt(s, 'Proof Kit', { x: cols[1], y: hy, w: 1.2, h: 0.35, fontSize: S14, bold: true, color: TINT, align: 'right' });
  txt(s, 'Claude alone', { x: cols[2], y: hy, w: 1.4, h: 0.35, fontSize: S14, bold: true, align: 'right' });
  txt(s, 'Takeaway', { x: cols[3] + 0.3, y: hy, w: 3, h: 0.35, fontSize: S14, bold: true });
  const rows = [['Avg. questions per reply', '1.0', '3.6', 'As designed', false],
    ['Required items covered, of 36 · by reply 4', '22', '31', 'Claude alone: more', true],
    ['Unspoken concerns, of 9 · avg. per scenario', '7.0', '7.3', 'Small difference', false]];
  rows.forEach(([a, p, c, n, b], i) => {
    const y = 2.6 + i * 1.0;
    rule(s, L, y, CW, false);
    txt(s, a, { x: cols[0], y: y + 0.25, w: 5.5, h: 0.5, bold: b });
    txt(s, p, { x: cols[1], y: y + 0.25, w: 1.2, h: 0.5, fontFace: OUT, bold: b, align: 'right' });
    txt(s, c, { x: cols[2], y: y + 0.25, w: 1.4, h: 0.5, fontFace: OUT, bold: b, align: 'right' });
    txt(s, n, { x: cols[3] + 0.3, y: y + 0.25, w: CW - 8.65, h: 0.5, bold: b });
  });
  caption(s, 'Dec 10 version · 6 new scenarios · pre-set bar not met · Claude alone = Claude without Proof Kit · user role and scoring played by models');
}

// 13 engine measure
{
  const s = slide('bg-bl', 'MEASURE · RUN CHECK', T([['Run Check '], ['Blind Test', 1]]),
    'S1–S10 are the names of sealed test sets. S1 is the pre-registered main measurement; S2–S10 are additional measurements that do not change that verdict. 40 pairs of flawed and fixed contracts were written by a model that never saw the engine. Fixed-version failures are raw counts, not reviewed one by one by a person. The re-measurement reran the same 40 pairs after fixing the engine based on why it missed, so it is not a new measurement. The engine fix made 2 more flaws testable, so the denominator became 53. For S2–S10, the pre-set string rules alone give 6/47 found; the rest are drafts from the measurement session, which had seen the results, confirmed by me. Isolation of the authoring also had gaps (recorded in the README).');
  txt(s, 'Testable flaws found', { x: L, y: 2.15, w: CW, h: 0.4, align: 'center' });
  txt(s, '33 / 51', { x: L, y: 2.55, w: CW, h: 1.2, fontFace: OUT, fontSize: S72, bold: true, valign: 'middle', align: 'center' });
  [['S1 · Pre-registered main run', '2 / 4', 'Fixed-version failures: 9', 2.42], ['S2–S10 · Extra runs · some judged post hoc', '31 / 47', 'Fixed-version failures: 25', 6.92]].forEach(([lab, n, f, gx]) => {
    rule(s, gx, 4.3, 4.0, false);
    txt(s, lab, { x: gx, y: 4.55, w: 4.0, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    txt(s, n, { x: gx, y: 4.95, w: 4.0, h: 0.8, fontFace: OUT, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
    txt(s, f, { x: gx, y: 5.85, w: 4.0, h: 0.45, align: 'center' });
  });
  caption(s, '40 pairs of vulnerable and fixed contracts · the authoring model never saw the run check code · fixed-version failure = a failure on a fixed contract, raw count not reviewed one by one · re-measurement (not blind, same 40 pairs after fixing the run check) 41 / 53 · of 31 failures, 16 look like real flaws left in the fixed version (model reading, not yet checked by a person)');
}

// 14 limits — stacked bar
{
  const s = slide('bg-red', 'LIMITS', T([['Test Coverage '], ['51 / 108', 1]], RED),
    'Of the 108 seeded flaws, only 51 could be tested by the engine, and it found 33 of those. Against all 108, that is 33. The pre-set goal of 0 fixed-version failures was missed in both S1 (9) and S2–S10 (25). The measurement records and engine limits are published in the README.');
  txt(s, '108 seeded flaws', { x: L, y: 2.15, w: CW, h: 0.4, align: 'center' });
  const segs = [[33, '33', 'Found', BLUE, 0], [18, '18', 'Testable, missed', BLUE, 55], [21, '21', 'Circuit not testable', WH, 90], [36, '36', 'Unsupported attack types', WH, 90]];
  let x = L; const y = 3.45, h = 1.0;
  segs.forEach(([v, n, lab, col, tr]) => {
    const w = CW * v / 108;
    s.addShape(pres.shapes.RECTANGLE, { x, y, w: w - 0.05, h, fill: { color: col, transparency: tr }, line: { color: col === BLUE ? BLUE : WH, transparency: col === BLUE ? 0 : 75, width: 0.75 } });
    txt(s, n, { x, y, w: w - 0.05, h, fontFace: OUT, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
    txt(s, lab, { x, y: y + h + 0.15, w: w - 0.05, h: 0.4, fontSize: S14, align: 'center' });
    x += w;
  });
  const w51 = CW * 51 / 108;
  s.addShape(pres.shapes.LINE, { x: L, y: 3.2, w: w51 - 0.05, h: 0, line: { color: TINT, width: 1.5 } });
  txt(s, 'Testable 51', { x: L, y: 2.8, w: w51 - 0.05, h: 0.35, fontSize: S14, color: TINT, bold: true, align: 'center' });
  const w2 = (CW - 0.4) / 2;
  [['33 / 51 counts only testable flaws', 'Against all 108: 33 / 108', WH], ['Target missed', 'Goal: 0 fixed-version failures → actual 34', RED]].forEach(([a, b, c], i) => {
    const xx = L + i * (w2 + 0.4);
    rule(s, xx, 5.35, w2, false);
    txt(s, a, { x: xx, y: 5.55, w: w2, h: 0.5, bold: true, color: c, align: 'center' });
    txt(s, b, { x: xx, y: 6.1, w: w2, h: 0.5, align: 'center' });
  });
}

// 15 scope vs midnight-expert (checked midnight-expert cbb5607, 2026-12-10)
{
  const s = slide('bg-tr', 'SCOPE', 'Scope vs. midnight-expert',
    'This splits the 108 from the previous slide using Proof Kit\'s own categories. In midnight-expert, /audit-compact has an LLM reviewer read the code against a threat list and hands Critical and High findings to midnight-verify, which checks them with the target contract, a small test contract, or source research, and may end as inconclusive (as of commit cbb5607, Dec 10). Proof Kit leaves impersonation and authorization, false witness values, and caller-supplied time values to midnight-expert; these are the 18. We have not run midnight-expert to see whether it actually catches these 18. Proof Kit works from the privacy spec and, with no LLM, runs the contract many times changing only private inputs and compares the ledger records. It found 33 of the 51 testable flaws. The remaining 39 are 14 linking, 21 where the circuit could not be tested, and 4 outside the taxonomy (state reuse, double spending, etc.). midnight-expert\'s list also has exposure and linking items, so the areas overlap; the difference is that Proof Kit judges against the spec, from execution results only.');
  const cs = [['Left to midnight-expert · unverified', '18', 'Auth 8 · false witness, caller time 10', 'LLM code review, serious findings to midnight-verify', false],
    ['Proof Kit run check', '51', 'Testable · 33 found', 'Spec-based, no LLM, varies only private inputs', true],
    ['Not yet testable by Proof Kit', '39', 'Linking 14 · circuit untested 21 · other 4', 'Flaws the engine cannot express or run', false]];
  const gap = 0.4, w = (CW - 2 * gap) / 3;
  cs.forEach(([hd, n, sub, d, hl], i) => {
    const x = L + i * (w + gap), y = 2.75;
    rule(s, x, y, w, hl);
    txt(s, hd, { x, y: y + 0.3, w, h: 0.3, fontSize: S14, color: TINT, bold: true, align: 'center' });
    txt(s, n, { x, y: y + 0.7, w, h: 0.9, fontFace: OUT, fontSize: S40, bold: true, align: 'center', valign: 'middle', color: hl ? TINT : WH });
    txt(s, sub, { x, y: y + 1.7, w, h: 0.35, fontSize: S14, align: 'center' });
    txt(s, d, { x: x + 0.15, y: y + 2.2, w: w - 0.3, h: 1.0, align: 'center' });
  });
  caption(s, 'midnight-expert as of its Dec 10 commit · categories set by Proof Kit · midnight-expert\'s list also has exposure and linking items · not run on the 108', 6.4);
}

// 16 roadmap (user 12/13 request; only confirmed items)
{
  const s = slide('bg-tr', 'ROADMAP', 'Roadmap',
    'What comes next. The goal is to contribute Proof Kit to midnight-expert as a new plugin. The hook that redraws the map automatically on spec save is in place, but I have not yet confirmed it works in a real Claude Code session. Some spec items (such as values kept per step) do not show on the map yet. Every user in the chat tests so far has been a model; a test where someone who did not build the repo goes from install to reading the map is still to come. The run check cannot yet find exposures that open up depending on earlier call arguments, or that only show when two circuits are combined.');
  const rows = [['Contribution', 'Contribute to midnight-expert as a new plugin'],
    ['Live map updates', 'Verify auto-redraw on spec save in a real session'],
    ['Map coverage', 'Show spec items the map still leaves out'],
    ['Tests with real people', 'From install to reading the map, with people, not models'],
    ['Run check coverage', 'Find exposures via prior call args and circuit pairs']];
  rows.forEach(([d, q], i) => srow(s, 2.2 + i * 0.94, d, q, null, true));
}

// 17 closing — install + feedback
{
  const s = pres.addSlide({ masterName: 'bg-cover' });
  txt(s, 'Install & Feedback', { x: L, y: 0.95, w: CW, h: 0.85, fontSize: S40, bold: true, valign: 'middle', align: 'center' });
  s.addShape(pres.shapes.RECTANGLE, { x: 5.67, y: 1.95, w: 2.0, h: 2.0, fill: { color: WH }, line: { color: WH } });
  s.addImage({ path: A('qr.png'), x: 5.75, y: 2.03, w: 1.84, h: 1.84 });
  txt(s, 'github.com/THISISMYCOSMOS/krnightforce', { x: L, y: 4.25, w: CW, h: 0.4, fontFace: OUT, align: 'center' });
  txt(s, '/plugin marketplace add THISISMYCOSMOS/krnightforce\n/plugin install proof@krnightforce', { x: 3.69, y: 4.85, w: 6.3, h: 0.8, fontFace: MONO, fontSize: S14, lineSpacingMultiple: 1.3 });
  rule(s, 2.97, 5.75, 7.4, false);
  txt(s, 'Could you understand the app\'s data flow and disclosure from the map alone?\nWas there anything you wanted to check that the map didn\'t show?', { x: L, y: 6.0, w: CW, h: 0.9, align: 'center', lineSpacingMultiple: 1.2 });
  logo(s);
  s.addNotes('I need feedback from people who have built Midnight apps. Testing with real people has not happened yet; it is the next step.');
}

pres.writeFile({ fileName: process.argv[2] || 'deck.pptx' }).then(f => console.log('wrote', f));
