// ESLint flat config: @eslint/js recommended, browser globals, ES modules.
import js from '@eslint/js';
import globals from 'globals';

const DOM_ONLY = 'Build the DOM with h() / textContent (dom.js); the site never parses HTML strings.';
const NO_INLINE = { selector: "CallExpression[callee.property.name='setAttribute'][arguments.0.value=/^(style|on[a-z]+)$/i]", message: 'Inline styles / handlers need CSP exceptions: use el.style.setProperty() or addEventListener().' };
// Thai has no 「・」「」（）《》／＋: what the code joins shows on the Thai page as it is (README 語言)
const THAI_PUNCT = { selector: 'TemplateElement[value.raw=/[\\u3000-\\u303f\\uff00-\\uffef\\u30fb]/]', message: 'Chinese punctuation in a template literal reaches the Thai page too: join with SEP, paren() or quote() from site/js/i18n.js, or put it in a tr() string (README 語言).' };

export default [
  // site/vendor/ and pb_hooks/lib/{trip-check,legs,rail-graph}.js are generated or third-party
  // (checked by SHA-256, tools/build-validator.mjs --check or tools/build-rail.mjs --check);
  // pb_data/ is PocketBase's own data folder.
  { ignores: ['node_modules/', 'site/vendor/', '.worktrees/', 'pb_data/', 'pb_hooks/lib/trip-check.js', 'pb_hooks/lib/legs.js', 'pb_hooks/lib/rail-graph.js'] },
  js.configs.recommended,
  {
    files: ['site/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      // HTML-string sinks and string-to-code: not allowed anywhere in the site code (#10).
      'no-restricted-properties': ['error',
        { property: 'innerHTML', message: DOM_ONLY },
        { property: 'outerHTML', message: DOM_ONLY },
        { property: 'insertAdjacentHTML', message: DOM_ONLY },
        { property: 'setHTML', message: 'Use Popup#setDOMContent with nodes built by h().' },
        { property: 'createContextualFragment', message: DOM_ONLY },
        { property: 'parseFromString', message: DOM_ONLY },
        { object: 'document', property: 'write', message: DOM_ONLY },
        { object: 'document', property: 'writeln', message: DOM_ONLY },
      ],
      'no-restricted-syntax': ['error', NO_INLINE],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
    },
  },
  {
    // what the page writes in either language (the editor, check.js and the modules the tools
    // share write Chinese only; i18n.js holds the helpers that differ by language)
    files: ['site/js/**/*.js'],
    ignores: ['site/js/edit/**', 'site/js/check.js', 'site/js/legs.js', 'site/js/derive.js', 'site/js/geo.js', 'site/js/i18n.js'],
    rules: { 'no-restricted-syntax': ['error', NO_INLINE, THAI_PUNCT] },
  },
  { files: ['site/js/edit/login.js'], rules: { 'no-restricted-syntax': ['error', NO_INLINE, THAI_PUNCT] } },
  {
    // the service worker: a classic worker script (site/sw.js)
    files: ['site/sw.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: { ...globals.serviceworker },
    },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // PocketBase JS hooks and migrations (goja, CommonJS-style require / module.exports)
    files: ['pb_hooks/**/*.js', 'pb_migrations/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: Object.fromEntries([
        '$app', '$os', '$security', '$apis', '__hooks', 'console', 'toString', 'migrate',
        'onRecordEnrich', 'onRecordCreateRequest', 'onRecordUpdateRequest', 'onRecordsListRequest', 'onRecordViewRequest', 'onRecordAuthWithPasswordRequest', 'unmarshal',
        'routerAdd', '$http', 'cronAdd', 'sleep', 'toBytes',
        'Collection', 'Record', 'Command', 'ApiError', 'BadRequestError', 'ForbiddenError',
        'AutodateField', 'BoolField', 'DateField', 'FileField', 'JSONField', 'NumberField', 'SelectField', 'TextField',
      ].map((g) => [g, 'readonly'])),
    },
    rules: {
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    files: ['eslint.config.js', 'tools/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
];
