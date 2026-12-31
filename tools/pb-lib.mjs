// PocketBase's own hook libraries (pb_hooks/lib/*.js, CommonJS for its JavaScript engine), loaded in
// Node, each in a context of its own: a check then runs the very code the server runs, not a copy.
// Only libraries that do not call PocketBase work here ($app, $http and the like do not exist).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/**
 * @param {string} root  the repository
 * @param {string} name  a file of pb_hooks/lib/, without .js
 * @returns {any}  its module.exports
 */
export function pbLib(root, name) {
  const hooks = path.join(root, 'pb_hooks');
  /** @param {string} file */
  const load = (file) => {
    const mod = { exports: /** @type {Record<string, unknown>} */ ({}) };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), { module: mod, exports: mod.exports, console, __hooks: hooks, require: load }, { filename: file });
    return mod.exports;
  };
  return load(path.join(hooks, 'lib', `${name}.js`));
}
