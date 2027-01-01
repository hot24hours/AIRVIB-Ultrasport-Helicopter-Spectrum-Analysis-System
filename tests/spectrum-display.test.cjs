const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html', 'utf8');
const block = html.match(/\/\* spectrum-display:start \*\/([\s\S]*?)\/\* spectrum-display:end \*\//);
const api = {};
if (block) vm.runInNewContext(block[1], api);
function record(id, maxRpm, values, eligible = true) {
  return { id, maxRpm, plotEligible: eligible, channel: 1, visible: true,
    points: values.map((ips, bin) => ({ bin, rpm: bin * 100, ips })) };
}
test('print location rows retain per-record channel and location, including hidden records', () => {
  const rows = api.sensorLocationReportRows([
    { channel: 1, measure: 1, fileName: 'first.txt', sensorLocation: '  引擎支架  ', visible: true },
    { channel: 1, measure: 2, fileName: 'second.txt', sensorLocation: '機身位置', visible: false },
    { channel: 2, measure: 1, fileName: 'third.txt', sensorLocation: '  ' }
  ]);
  assert.deepEqual(Array.from(rows, r => [r.channel, r.measure, r.fileName, r.location, r.visible]), [
    [1, 1, 'first.txt', '引擎支架', true], [1, 2, 'second.txt', '機身位置', false]
  ]);
  assert.equal(api.sensorLocationReportRows([]).length, 0);
});
test('display selection filters by span and record without including raw-only data', () => {
  assert.equal(typeof api.filterSpectrumRecords, 'function');
  const records = [record('a', 6000, []), record('b', 60000, []), record('c', 6000, [], false)];
  assert.deepEqual(Array.from(api.filterSpectrumRecords(records, '6000', 'all'), x => x.id), ['a']);
  assert.deepEqual(Array.from(api.filterSpectrumRecords(records, 'all', 'b'), x => x.id), ['b']);
  assert.equal(api.filterSpectrumRecords(records, '6000', 'b').length, 0);
});
test('top IPS samples are raw bins sorted descending with stable ties and source coordinates', () => {
  const ds = { amplitudeUnit: 'IPS', binStep: 7.5, rawValues: [0, 4, 4, 3, 2, 1, 0, 8, 7, 6, 5, 9] };
  const rows = api.topIpsSamples(ds);
  assert.equal(rows.length, 10);
  assert.deepEqual(Array.from(rows.slice(0, 4), p => [p.bin, p.ips, p.rpm]),
    [[11, 9, 82.5], [7, 8, 52.5], [8, 7, 60], [9, 6, 67.5]]);
  assert.deepEqual(Array.from(rows.filter(p => p.ips === 4), p => p.bin), [1, 2]);
  assert.equal(api.topIpsSamples({ ...ds, amplitudeUnit: 'G' }).length, 0);
  assert.equal(api.topIpsSamples(null).length, 0);
  assert.deepEqual(Array.from(api.topIpsSamples({ amplitudeUnit: 'IPS', binStep: 1, rawValues: [2, 2, NaN] }), p => p.bin), [0, 1]);
});
test('peak pages sort all local maxima in the selected window and retain source identity', () => {
  assert.equal(typeof api.buildPeakPage, 'function');
  const records = [record('a', 6000, [0, 0.2, 0, 0.8, 0]), record('b', 6000, [0, 0.5, 0, 0.1, 0])];
  const byFreq = api.buildPeakPage(records, 0, 400, 0, 'frequency', 0, 2);
  assert.equal(byFreq.total, 4);
  assert.deepEqual(Array.from(byFreq.rows, x => [x.dsId, x.rpm]), [['b', 100], ['a', 100]]);
  const byAmp = api.buildPeakPage(records, 0, 400, 0, 'amplitude', 1, 2);
  assert.deepEqual(Array.from(byAmp.rows, x => [x.dsId, x.rpm]), [['a', 100], ['b', 300]]);
  const filtered = api.buildPeakPage(records, 0, 400, 250, 'frequency', 99, 2);
  assert.equal(filtered.total, 2);
  assert.equal(filtered.page, 0);
  assert.equal(api.buildPeakPage([], 0, 400, 0, 'amplitude', -1, 2).rows.length, 0);
});
