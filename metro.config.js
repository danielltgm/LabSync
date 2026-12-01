const fs = require('node:fs');
const { getDefaultConfig } = require('expo/metro-config');
const { withUniwindConfig } = require('uniwind/metro');

// ponytail: Windows without Watchman opens 13,711 fs.watch handles across node_modules -> EMFILE.
if (process.platform === 'win32') {
  const rawWatch = fs.watch.bind(fs);
  const noopWatcher = { on() { return this; }, once() { return this; }, close() {} };
  fs.watch = (filename, ...rest) =>
    /[\\/](node_modules|\.git)([\\/]|$)/.test(String(filename)) ? noopWatcher : rawWatch(filename, ...rest);
}

const config = getDefaultConfig(__dirname);

module.exports = withUniwindConfig(config, {
  cssEntryFile: './src/global.css',
  dtsFile: './uniwind-types.d.ts',
});
