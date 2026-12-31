// .live 包校验器（后端 MCP 用），规则与 @kne/live-package/src/validate.js 保持一致；
// 修改任一处须同步另一处，并以 live-package-rfc/SPEC.zh-CN.md 为准。
import { COMPONENT_NAME_REG, IDENT_REG, LIVE_BUILTINS, LIVE_MAX_DEPTH, LIVE_SPEC_VERSION, NAME_REG, REMOTE_TOKEN_REG } from './constants.ts';
import { normalizeComponentDefinition, normalizeManifest, normalizePackagePath } from './package.ts';
import type { ComponentDefinition, LiveManifest, LivePackage } from './package.ts';

const pushError = (errors: string[], message: string) => {
  errors.push(message);
};

const collectLayerNames = (definition: ComponentDefinition): string[] => {
  const names: string[] = [];
  Object.keys(definition.scope || {}).forEach(name => names.push(name));
  (definition.libs || []).forEach(lib => {
    if (lib?.name) names.push(String(lib.name));
    (Array.isArray(lib?.alias) ? lib.alias : []).forEach((alias: unknown) => names.push(String(alias)));
  });
  Object.keys(definition.dependencies || {}).forEach(name => names.push(name));
  Object.keys(definition.components || {}).forEach(name => names.push(name));
  return names;
};

const validateStyleList = (definition: ComponentDefinition, files: Record<string, string>, errors: string[], prefix: string) => {
  const styles = definition.styles || [];
  const partials = definition.styleDependencies || [];
  const seen = new Set<string>();

  styles.forEach(item => {
    const path = normalizePackagePath(item);
    if (!path || !/\.(css|scss)$/.test(path)) {
      pushError(errors, `${prefix}styles 路径无效: ${String(item)}`);
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(files, path)) {
      pushError(errors, `${prefix}缺少样式文件: ${path}`);
    }
    seen.add(path);
  });

  partials.forEach(item => {
    const path = normalizePackagePath(item);
    if (!path || !path.endsWith('.scss')) {
      pushError(errors, `${prefix}styleDependencies 路径无效: ${String(item)}`);
      return;
    }
    if (seen.has(path)) {
      pushError(errors, `${prefix}styles 与 styleDependencies 重复: ${path}`);
    }
    if (!Object.prototype.hasOwnProperty.call(files, path)) {
      pushError(errors, `${prefix}缺少样式 partial: ${path}`);
    }
  });
};

interface ValidateDefinitionOptions {
  prefix: string;
  depth: number;
  entryStack: string[];
  remotes: Set<string>;
}

const validateDefinition = (
  definition: ComponentDefinition,
  files: Record<string, string>,
  errors: string[],
  options: ValidateDefinitionOptions
) => {
  const { prefix, depth, entryStack, remotes } = options;
  if (depth > LIVE_MAX_DEPTH) {
    pushError(errors, `${prefix}嵌套深度超过 ${LIVE_MAX_DEPTH}`);
    return;
  }

  const entry = normalizePackagePath(definition.entry);
  if (!entry) {
    pushError(errors, `${prefix}entry 无效`);
  } else if (!/\.(jsx|js)$/.test(entry)) {
    pushError(errors, `${prefix}entry 必须是 .jsx 或 .js: ${entry}`);
  } else if (!Object.prototype.hasOwnProperty.call(files, entry)) {
    pushError(errors, `${prefix}缺少入口文件: ${entry}`);
  } else if (entryStack.includes(entry)) {
    pushError(errors, `${prefix}组件定义存在循环: ${entry}`);
  }

  Object.keys(definition.scope || {}).forEach(name => {
    const token = definition.scope[name];
    if (!IDENT_REG.test(name)) {
      pushError(errors, `${prefix}scope 名无效: ${name}`);
    }
    if (!REMOTE_TOKEN_REG.test(token || '')) {
      pushError(errors, `${prefix}scope token 无效: ${name}`);
      return;
    }
    const remoteName = String(token).split(':')[0];
    if (!remotes.has(remoteName) && remoteName !== 'components-core') {
      pushError(errors, `${prefix}scope 引用了未声明的 remote: ${remoteName}`);
    }
  });

  (definition.libs || []).forEach((lib, index) => {
    if (!lib || !IDENT_REG.test(String(lib.name || ''))) {
      pushError(errors, `${prefix}libs[${index}].name 无效`);
    }
    (Array.isArray(lib?.alias) ? lib.alias : []).forEach((alias: unknown) => {
      if (!IDENT_REG.test(String(alias))) {
        pushError(errors, `${prefix}libs alias 无效: ${String(alias)}`);
      }
    });
  });

  Object.keys(definition.dependencies || {}).forEach(name => {
    const path = normalizePackagePath(definition.dependencies[name]);
    if (!IDENT_REG.test(name)) {
      pushError(errors, `${prefix}dependencies 名无效: ${name}`);
    }
    if (!path || !Object.prototype.hasOwnProperty.call(files, path)) {
      pushError(errors, `${prefix}缺少依赖文件: ${String(definition.dependencies[name])}`);
    } else if (!/\.(js|jsx)$/.test(path)) {
      pushError(errors, `${prefix}dependencies 必须是 .js 或 .jsx: ${path}`);
    }
  });

  const names = collectLayerNames(definition);
  const seen = new Set<string>();
  names.forEach(name => {
    if (LIVE_BUILTINS.includes(name)) {
      pushError(errors, `${prefix}注入名与内置名冲突: ${name}`);
    }
    if (seen.has(name)) {
      pushError(errors, `${prefix}注入名重复: ${name}`);
    }
    seen.add(name);
  });

  if (definition.props?.schema && definition.props.schema.type && definition.props.schema.type !== 'object') {
    pushError(errors, `${prefix}props.schema.type 必须为 object`);
  }

  validateStyleList(definition, files, errors, prefix);

  const nextStack = entry ? entryStack.concat(entry) : entryStack;
  Object.keys(definition.components || {}).forEach(name => {
    if (!COMPONENT_NAME_REG.test(name)) {
      pushError(errors, `${prefix}components 名无效: ${name}`);
      return;
    }
    validateDefinition(normalizeComponentDefinition(definition.components[name]), files, errors, {
      prefix: `${prefix}${name}.`,
      depth: depth + 1,
      entryStack: nextStack,
      remotes
    });
  });
};

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  manifest: LiveManifest;
}

export const validateLivePackage = (pkg: Partial<LivePackage> | null | undefined, { hostRemotes = [] as string[] } = {}): ValidationResult => {
  const errors: string[] = [];
  if (!pkg || typeof pkg !== 'object') {
    return { ok: false, errors: ['包内容无效'], manifest: normalizeManifest(null) };
  }

  const files = pkg.files && typeof pkg.files === 'object' ? pkg.files : {};
  const manifest = normalizeManifest(pkg.manifest);
  const remotes = new Set<string>(
    (manifest.remotes || [])
      .map(item => (item as Record<string, unknown>)?.remote)
      .filter((item): item is string => typeof item === 'string' && Boolean(item))
      .concat(hostRemotes)
  );

  if (manifest.specVersion !== LIVE_SPEC_VERSION) {
    pushError(errors, `specVersion 必须为 ${LIVE_SPEC_VERSION}`);
  }
  if (!NAME_REG.test(manifest.name || '')) {
    pushError(errors, 'name 必须匹配 ^[A-Z][A-Za-z0-9]*$');
  }
  if (!String(manifest.version || '').trim()) {
    pushError(errors, 'version 不能为空');
  }

  const remoteNames: string[] = [];
  (manifest.remotes || []).forEach((item, index) => {
    const remote = (item as Record<string, unknown>)?.remote;
    if (!remote) {
      pushError(errors, `remotes[${index}].remote 不能为空`);
      return;
    }
    if (remoteNames.includes(String(remote))) {
      pushError(errors, `remote 重复: ${String(remote)}`);
    }
    remoteNames.push(String(remote));
  });

  Object.keys(files).forEach(path => {
    if (!normalizePackagePath(path)) {
      pushError(errors, `非法文件路径: ${path}`);
    }
  });

  validateDefinition(manifest, files, errors, {
    prefix: '',
    depth: 0,
    entryStack: [],
    remotes
  });

  return { ok: errors.length === 0, errors, manifest };
};
