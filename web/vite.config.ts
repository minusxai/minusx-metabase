import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react'
import path from 'path'
import child_process from 'child_process'
import { visualizer } from 'rollup-plugin-visualizer'
import defaults from './src/env.defaults.json'

export default ({ mode }) => {
  const publicKeys = Object.keys(defaults)
  const env = loadEnv(mode, __dirname, publicKeys)
  const publicDefines = Object.fromEntries(
    publicKeys.map(key => [`process.env.${key}`, JSON.stringify(env[key]) ?? 'undefined'])
  )
  return defineConfig({
    plugins: [
      react(),
      ...(mode === 'production' ? [visualizer({
        filename: 'web-build/bundle-analysis.html',
        open: false,
        gzipSize: true,
        brotliSize: true,
      })] : [])
    ],
    assetsInclude: ['**/*.md'],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    define: {
      ...publicDefines,
      'process.env.NODE_ENV': JSON.stringify(mode),
      'process.env.GIT_COMMIT_ID': JSON.stringify(child_process.execSync('git rev-parse --short HEAD').toString().trim()),
      'process.env.npm_package_version': JSON.stringify(process.env.npm_package_version || '')
    },
    server: {
      port: 3005,
    },
    build: {
      outDir: path.resolve(__dirname, './web-build'),
      emptyOutDir: true,
      sourcemap: mode === 'development',
      rollupOptions: {
        output: {
          manualChunks: {
            'monaco-editor': ['monaco-editor', '@monaco-editor/react', 'monaco-yaml'],
            'react-vendor': ['react', 'react-dom', 'react-redux', '@reduxjs/toolkit'],
            'ui-vendor': ['@chakra-ui/react', '@chakra-ui/icons', '@emotion/react', '@emotion/styled', 'framer-motion'],
            'utility-vendor': ['lodash', 'axios', 'query-string'],
            'apps-vendor': ['apps']
          }
        }
      }
    },
    root: path.resolve(__dirname, 'src/app'), // Set the root to your app directory
    publicDir: path.resolve(__dirname, 'public'), // Set the public directory to your public directory
  })
}
