import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    assetsInlineLimit: 4096,
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three-vendor';
          if (id.includes('node_modules/tone') || id.includes('node_modules/smplr')) return 'audio-vendor';
          if (id.includes('node_modules/gsap') || id.includes('node_modules/animejs')) return 'motion-vendor';
          return undefined;
        },
      },
    },
  },
});
