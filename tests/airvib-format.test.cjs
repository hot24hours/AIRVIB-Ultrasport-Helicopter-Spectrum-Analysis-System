const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');
const quality = html.match(/\/\* spectrum-quality:start \*\/([\s\S]*?)\/\* spectrum-quality:end \*\//)[1];
const parser = html.slice(html.indexOf('    function decodeAirvibBuffer('), html.indexOf('    function sortDatasetsByChannel('));
const context = { TextDecoder, Uint8Array, CHANNEL_COLORS: ['#000000'] };
vm.runInNewContext(quality + '\n' + parser, context);
function fixture(range, unit = 'IPS/RPM', blocks = '[MEASURE: 1 VIB CH: 1]\n0.1\n0.2') {
  return `//////// SPECTRUM BACKUP ////////\nDATE AND TIME: 09/12/2026 11:47\nVERSION: 1.66\nACQUISITION UNIT SN: AU-TEST\nDISPLAY UNIT SN: DU-TEST\nNUMBER OF MEASURE(S): 1\nUNIT: ${unit}\nFREQUENCY: 0-${range} RPM\n${blocks}`;
}
test('reads source metadata and all four ranges', () => {
  for (const range of [6000, 30000, 60000, 600000]) {
    const [ds] = context.parseAirvibTxt(fixture(range), 'sample.txt');
    assert.equal(ds.maxRpm, range);
    assert.equal(ds.amplitudeUnit, 'IPS');
    assert.equal(ds.frequencyUnit, 'RPM');
    assert.equal(ds.plotEligible, true);
    assert.equal(ds.metadata.version, '1.66');
    assert.equal(ds.metadata.acquisitionSerial, 'AU-TEST');
    assert.equal(ds.metadata.displaySerial, 'DU-TEST');
    assert.equal(ds.metadata.declaredMeasures, 1);
    assert.equal(ds.metadata.binCountSource, 'observed');
  }
});
test('keeps separate measurement and channel identifiers across blocks', () => {
  const blocks = '[MEASURE: 1 VIB CH: 8]\n0.1\n0.2\n[MEASURE: 2 VIB CH: 3]\n0.3\n0.4';
  const records = context.parseAirvibTxt(fixture(6000, 'IPS/RPM', blocks).replace('MEASURE(S): 1', 'MEASURE(S): 2'), 'multi.txt');
  assert.deepEqual(Array.from(records, d => [d.measure, d.channel]), [[1, 8], [2, 3]]);
});
test('preserves native units and raw values without treating g as IPS', () => {
  const [ds] = context.parseAirvibTxt(fixture(6000, 'G/RPM'), 'g.txt');
  assert.equal(ds.amplitudeUnit, 'G');
  assert.equal(ds.plotEligible, false);
  assert.deepEqual(Array.from(ds.rawValues), [0.1, 0.2]);
  assert.equal(ds.points.length, 0);
  const [unknown] = context.parseAirvibTxt(fixture(6000, 'UNKNOWN'), 'unknown.txt');
  assert.equal(unknown.plotEligible, false);
  assert(unknown.qualityIssues.some(i => i.code === 'unit-unknown'));
});
test('retains the source header and converts only the frequency axis from Hz to RPM', () => {
  const input = fixture(100, 'IPS/HZ').replace('0-100 RPM', '0-100 Hz');
  const [ds] = context.parseAirvibTxt(input, 'hz.txt');
  assert.equal(ds.maxRpm, 6000);
  assert.equal(ds.frequencyUnit, 'HZ');
  assert.equal(ds.binStep, 3000);
  assert(ds.metadata.sourceHeader.includes('UNIT: IPS/HZ'));
  assert.equal(ds.plotEligible, true);
});
test('cross-channel records can compare after confirmation in the same native unit', () => {
  const [a] = context.parseAirvibTxt(fixture(6000, 'G/RPM'), 'a.txt');
  const [b] = context.parseAirvibTxt(fixture(6000, 'G/RPM', '[MEASURE: 1 VIB CH: 2]\\n0.2\\n0.4').replaceAll('\\n', '\n'), 'b.txt');
  assert.equal(context.compareSpectrumAtRpm(b, a, 3000, { confirmed: false }).ok, false);
  const result = context.compareSpectrumAtRpm(b, a, 3000, { confirmed: true });
  assert.equal(result.ok, true);
  assert.equal(result.unit, 'G');
  assert.equal(result.percent, 100);
});
test('parses eight 800-point records without converting the spectrum again', () => {
  const values = Array.from({ length: 800 }, (_, i) => (i / 1000).toFixed(4)).join('\n');
  const blocks = Array.from({ length: 8 }, (_, i) =>
    `[MEASURE: ${i + 1} VIB CH: ${i + 1}]\n${values}`).join('\n');
  const records = context.parseAirvibTxt(
    fixture(600000, 'IPS/RPM', blocks).replace('MEASURE(S): 1', 'MEASURE(S): 8'), 'eight.txt'
  );
  assert.equal(records.length, 8);
  for (const ds of records) {
    assert.equal(ds.points.length, 800);
    assert.equal(ds.binStep, 750);
    assert.equal(ds.rawValues[799], 0.799);
    assert.equal(ds.points[799].ips, 0.799);
    assert.equal(ds.qualityIssues.length, 0);
  }
});
test('conflicting or missing units cannot enter the IPS chart', () => {
  const conflicting = fixture(6000, 'IPS/HZ');
  const [a] = context.parseAirvibTxt(conflicting, 'conflict.txt');
  assert.equal(a.plotEligible, false);
  assert(a.qualityIssues.some(i => i.code === 'unit-unknown'));
  const [b] = context.parseAirvibTxt(fixture(6000).replace('UNIT: IPS/RPM', ''), 'missing.txt');
  assert.equal(b.plotEligible, false);
  assert.equal(b.rawValues.length, 2);
});
