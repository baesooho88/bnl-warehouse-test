import { defineConfig } from 'vite'

// PC 자동 업로드 프로그램(agent/)을 파일 하나로 묶는다
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: 'agent/main.ts', outDir: 'dist-ssr', target: 'node24', rollupOptions: { output: { entryFileNames: 'agent.mjs' } } },
})
