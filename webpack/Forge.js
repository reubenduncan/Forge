const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyPlugin = require("copy-webpack-plugin");
const MiniCssExtractPlugin = require("mini-css-extract-plugin");
const MonacoWebpackPlugin = require('monaco-editor-webpack-plugin');
const { ROOT, isProd, cssRule, scssRule, assetRules, commonStats, commonResolve, makeDefinePlugin, makeWebpackBar, makeHmrPlugins, makeDevOutput, makeReactEsbuildOptions } = require('./common');

// Forge-only CSS rule: identical to the shared cssRule but with postcss-loader
// appended so Tailwind/autoprefixer run. Keeping this local to Forge.js means
// Tailwind stays scoped to the Forge bundle; other bundles use the plain cssRule.
const forgeCssRule = {
  test: /\.css$/i,
  use: [
    isProd ? MiniCssExtractPlugin.loader : 'style-loader',
    {
      loader: 'css-loader',
      options: { sourceMap: !isProd },
    },
    {
      loader: 'postcss-loader',
      options: { sourceMap: !isProd },
    },
  ],
};

module.exports = (name, color) => ({
  mode: isProd ? 'production' : 'development',
  entry: {
    forge: [
      './src/apps/forge/publicPath.ts',
      './src/apps/forge/index.tsx',
      './src/worker/worker-tex.ts'
    ],
    'forge-playtest': './src/apps/forge/scene/playRuntime.ts'
  },
  stats: commonStats,
  devtool: !isProd ? 'eval-source-map' : 'source-map',
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        loader: 'esbuild-loader',
        options: makeReactEsbuildOptions({
          loader: 'tsx',
          target: 'esnext',
          tsconfig: 'tsconfig.forge.json',
        }),
        exclude: /node_modules/,
      },
      forgeCssRule,
      scssRule,
      ...assetRules
    ],
  },
  plugins: [
    makeWebpackBar(name, color),
    makeDefinePlugin(),
    ...makeHmrPlugins(true),
    new HtmlWebpackPlugin({
      filename: 'index.html',
      chunks: ['forge'],
      template: 'src/apps/forge/index.html'
    }),
    new CopyPlugin({
      patterns: [
        { from: "src/assets/forge", to: "" },
        { from: "src/assets/icons/forge/icon.ico", to: "favicon.ico" },
        { from: "node_modules/wavesurfer.js/LICENSE", to: "licenses/wavesurfer.txt" },
      ],
    }),
    ...(isProd ? [new MiniCssExtractPlugin({
      filename: 'style.css'
    })] : []),
    new MonacoWebpackPlugin({
      globalAPI: true,
      languages: ['json', 'markdown', 'yaml', 'ini', 'xml', 'html', 'css', 'javascript', 'typescript', 'python', 'shell', 'sql', 'bat', 'powershell', 'lua', 'cpp']
    }),
  ],
  resolve: commonResolve,
  externals: {
    fs: 'window.fs',
    three: 'THREE',
    '@/apps/forge/KotOR': 'KotOR',
    '@/apps/game/KotOR': 'KotOR',
    '@/KotOR': 'KotOR',
  },
  output: {
    filename: '[name].js',
    path: path.resolve(ROOT, 'dist/forge'),
    globalObject: 'this',
    ...makeDevOutput('/forge/', 'kotor-forge'),
    assetModuleFilename: (pathData) => {
      const { filename } = pathData;
      if (filename.endsWith('.ts')) {
        return '[name].js';
      } else {
        return '[name][ext]';
      }
    },
  },
});
