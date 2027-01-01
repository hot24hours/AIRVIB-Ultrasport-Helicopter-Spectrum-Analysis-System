const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('index.html', 'utf8');
const block = html.match(/\/\* spectrum-quality:start \*\/([\s\S]*?)\/\* spectrum-quality:end \*\//);
const context = {};
if (block) vm.runInNewContext(block[1], context);
function api() {
  assert.equal(typeof context.assessSpectrumQuality, 'function', 'quality assessment is available');
  assert.equal(typeof context.compareSpectrumAtRpm, 'function', 'comparison is available');
  return context;
}
function dataset(channel = 1, values = [0.1, 0.2, 0.3]) {
  return {
    channel, amplitudeUnit: 'IPS', frequencyUnit: 'RPM', maxRpm: 300, binCount: 3, binStep: 100,
    qualityIssues: [],
    points: values.map((ips, bin) => ({ bin, rpm: bin * 100, ips }))
  };
}

test('quality flags missing range, mismatched bins and corrected negatives', () => {
  const { assessSpectrumQuality } = api();
  const issues = assessSpectrumQuality({
    frequencyRangeSpecified: false, declaredBins: 4, values: [0, 1, 2], negativeCount: 1
  });
  assert.deepEqual(Array.from(issues, x => x.code), ['range-unknown', 'bin-mismatch', 'negative-values']);
  assert(issues.every(x => x.blocking));
});

test('comparison requires confirmation and matching units and grids, independent of channel', () => {
  const { compareSpectrumAtRpm } = api();
  const current = dataset(), baseline = dataset();
  assert.equal(compareSpectrumAtRpm(current, baseline, 100, {}).ok, false);
  assert.equal(compareSpectrumAtRpm(current, dataset(2), 100, { confirmed: true }).ok, true);
  assert.equal(compareSpectrumAtRpm(current, { ...baseline, amplitudeUnit: 'G' }, 100, { confirmed: true }).ok, false);
  assert.equal(compareSpectrumAtRpm(current, { ...baseline, binStep: 50 }, 100, { confirmed: true }).ok, false);
});

test('comparison uses the same original bin and handles zero baseline', () => {
  const { compareSpectrumAtRpm } = api();
  const result = compareSpectrumAtRpm(dataset(1, [0, 0.4, 0.3]), dataset(), 100, { confirmed: true });
  assert.equal(result.ok, true);
  assert.equal(result.binRpm, 100);
  assert.equal(result.current, 0.4);
  assert.equal(result.baseline, 0.2);
  assert.equal(result.percent, 100);
  const zero = compareSpectrumAtRpm(dataset(), dataset(1, [0, 0, 0]), 100, { confirmed: true });
  assert.equal(zero.ok, true);
  assert.equal(zero.percent, null);
});

test('quality issues, filtered bins and out-of-range frequencies prevent comparison', () => {
  const { compareSpectrumAtRpm } = api();
  const bad = { ...dataset(), qualityIssues: [{ code: 'bin-mismatch', blocking: true }] };
  assert.equal(compareSpectrumAtRpm(bad, dataset(), 100, { confirmed: true }).ok, false);
  assert.equal(compareSpectrumAtRpm(dataset(), dataset(), 100, { confirmed: true, highpassRpm: 150 }).ok, false);
  assert.equal(compareSpectrumAtRpm(dataset(), dataset(), 400, { confirmed: true }).ok, false);
  assert.equal(compareSpectrumAtRpm(dataset(), dataset(), NaN, { confirmed: true }).ok, false);
});
