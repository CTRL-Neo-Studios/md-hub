// @ts-check
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt({
  // Reference code from design spikes, not part of the app.
  ignores: ['plans/**'],
}, {
  rules: {
    // As in the Nuxt UI templates: single-word components such as Logo are fine.
    'vue/multi-word-component-names': 'off',
  },
}, {
  // The drive must not depend on any app built on it (plans/README.md, invariant 1).
  files: ['layers/drive/**'],
  rules: {
    'no-restricted-imports': ['error', {
      patterns: [{
        group: ['#layers/md', '#layers/md/**', '**/md', '**/md/**'],
        message: 'layers/drive must not import from layers/md.',
      }],
    }],
  },
})
