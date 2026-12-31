import { stringifyManifest } from '@kne/live-package';

/**
 * 新建文件时使用的起步模板：
 * 一张简洁的欢迎卡片，演示 props、子组件、样式三类基础能力，便于直接在此基础上修改。
 */
export function createStarterPackage(): { manifest: Record<string, unknown>; files: Record<string, string> } {
  const manifest = {
    specVersion: '1.0.0',
    name: 'StarterCard',
    displayName: 'Live Starter',
    version: '1.0.0',
    description: 'Live Component 起步模板：欢迎卡片示例与 .live 功能说明',
    remotes: [],
    entry: 'src/index.jsx',
    scope: {},
    libs: [],
    dependencies: {},
    components: {
      Chip: {
        entry: 'src/Chip.jsx',
        scope: {},
        libs: [],
        dependencies: {},
        components: {},
        styles: [],
        styleDependencies: [],
        props: {
          schema: {
            type: 'object',
            properties: {
              text: { type: 'string', default: '' },
            },
          },
          defaults: { text: '' },
        },
      },
    },
    styles: ['src/styles/index.css'],
    styleDependencies: [],
    props: {
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string', default: '你好，Live Component' },
          subtitle: {
            type: 'string',
            default: '编辑源码即可实时预览；样式、子组件与资源都打包在这一个 .live 文件里。',
          },
          accent: { type: 'string', default: '#22c3e6' },
          tags: {
            type: 'array',
            items: { type: 'string' },
            default: ['JSX', '样式', '子组件'],
          },
        },
      },
      defaults: {
        title: '你好，Live Component',
        subtitle: '编辑源码即可实时预览；样式、子组件与资源都打包在这一个 .live 文件里。',
        accent: '#22c3e6',
        tags: ['JSX', '样式', '子组件'],
      },
    },
  };

  const entry = `<div className="starter-card" style={{ '--starter-accent': props.accent }}>
  <span className="starter-glow" aria-hidden="true" />
  <div className="starter-head">
    <span className="starter-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <path d="M14 4.2h1.9l-2.2 5.5h4.9L10.8 19.8l1.7-6.8H7.9L14 4.2z" fill="currentColor" />
      </svg>
    </span>
    <div className="starter-copy">
      <h2 className="starter-title">{props.title}</h2>
      <p className="starter-subtitle">{props.subtitle}</p>
    </div>
  </div>
  <div className="starter-tags">
    {(props.tags || []).map(tag => (
      <Chip key={tag} text={tag} />
    ))}
  </div>
  <div className="starter-format">
    <div className="starter-format-title">.live 组件是什么</div>
    <ul className="starter-format-list">
      <li>单文件即组件：清单、源码、样式与资源全部打包在一个 .live 文件里</li>
      <li>实时预览：编辑即生效，支持子组件拆分与明暗主题自适应</li>
      <li>可扩展：可组合远程组件与工具库，也支持本地 AI 通过 MCP 生成和编辑</li>
    </ul>
  </div>
  <div className="starter-foot">
    <span className="starter-dot" aria-hidden="true" />
    在「设置」中可配置远程组件、工具库与本地 MCP
  </div>
</div>
`;

  const chip = `<span className="starter-chip">{props.text}</span>
`;

  const css = `.starter-card {
  position: relative;
  overflow: hidden;
  box-sizing: border-box;
  max-width: 620px;
  padding: 28px 30px 22px;
  border-radius: 20px;
  border: 1px solid rgba(128, 128, 128, 0.2);
  background: rgba(255, 255, 255, 0.78);
  background: linear-gradient(
      135deg,
      color-mix(in srgb, var(--starter-accent) 14%, transparent),
      transparent 62%
    ),
    rgba(255, 255, 255, 0.78);
  box-shadow:
    0 18px 40px -26px color-mix(in srgb, var(--starter-accent) 70%, transparent),
    0 2px 10px rgba(15, 23, 42, 0.06);
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  line-height: 1.5;
}

.starter-glow {
  position: absolute;
  top: -72px;
  right: -56px;
  width: 190px;
  height: 190px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--starter-accent) 38%, transparent), transparent 68%);
  pointer-events: none;
}

.starter-head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
}

.starter-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 46px;
  height: 46px;
  border-radius: 14px;
  color: #fff;
  background: linear-gradient(135deg, var(--starter-accent), color-mix(in srgb, var(--starter-accent) 55%, #ffffff));
  box-shadow: 0 10px 20px -10px color-mix(in srgb, var(--starter-accent) 80%, transparent);
}

.starter-copy {
  min-width: 0;
}

.starter-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.2px;
  color: inherit;
}

.starter-subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: rgba(60, 60, 67, 0.66);
}

.starter-tags {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 20px;
}

.starter-chip {
  display: inline-flex;
  align-items: center;
  padding: 4px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  color: color-mix(in srgb, var(--starter-accent) 78%, #1d1d1f);
  background: color-mix(in srgb, var(--starter-accent) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--starter-accent) 32%, transparent);
}

.starter-format {
  position: relative;
  margin-top: 20px;
  padding: 14px 16px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--starter-accent) 6%, transparent);
  border: 1px solid color-mix(in srgb, var(--starter-accent) 18%, transparent);
}

.starter-format-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.4px;
  color: color-mix(in srgb, var(--starter-accent) 78%, #1d1d1f);
  margin-bottom: 8px;
}

.starter-format-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
  font-size: 12.5px;
  line-height: 1.55;
  color: rgba(60, 60, 67, 0.72);
}

.starter-format-list li {
  position: relative;
  padding-left: 14px;
}

.starter-format-list li::before {
  content: '';
  position: absolute;
  left: 2px;
  top: 8px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--starter-accent);
}

.starter-foot {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 22px;
  padding-top: 14px;
  border-top: 1px dashed rgba(128, 128, 128, 0.28);
  font-size: 12px;
  color: rgba(60, 60, 67, 0.58);
}

.starter-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--starter-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--starter-accent) 22%, transparent);
}

@media (prefers-color-scheme: dark) {
  .starter-card {
    background: rgba(255, 255, 255, 0.06);
    background: linear-gradient(
        135deg,
        color-mix(in srgb, var(--starter-accent) 18%, transparent),
        transparent 62%
      ),
      rgba(255, 255, 255, 0.06);
    border-color: rgba(255, 255, 255, 0.14);
    box-shadow:
      0 18px 40px -26px color-mix(in srgb, var(--starter-accent) 80%, transparent),
      0 2px 10px rgba(0, 0, 0, 0.35);
    color: rgba(255, 255, 255, 0.92);
  }

  .starter-subtitle {
    color: rgba(235, 235, 245, 0.62);
  }

  .starter-format-title {
    color: color-mix(in srgb, var(--starter-accent) 62%, #ffffff);
  }

  .starter-format-list {
    color: rgba(235, 235, 245, 0.62);
  }

  .starter-chip {
    color: color-mix(in srgb, var(--starter-accent) 62%, #ffffff);
  }

  .starter-foot {
    border-top-color: rgba(255, 255, 255, 0.16);
    color: rgba(235, 235, 245, 0.55);
  }
}
`;

  const readme = `# StarterCard

Live Component（\`.live\`）起步模板：一个自包含的 React 组件包。

## 它能做什么

- 单文件即组件：清单、源码、样式与资源全部打包在一个 \`.live\` 文件里
- 实时预览：在 Live Studio 中编辑即生效，支持子组件拆分与明暗主题自适应
- 可扩展：可组合远程组件与工具库，也支持本地 AI Agent 通过 MCP 生成和编辑

## 文件说明

- \`manifest.json\`：组件清单与可配置参数（title、subtitle、accent、tags）
- \`src/index.jsx\`：欢迎卡片入口
- \`src/Chip.jsx\`：标签子组件
- \`src/styles/index.css\`：卡片样式
`;

  return {
    manifest,
    files: {
      'manifest.json': stringifyManifest(manifest),
      'README.md': readme,
      'src/index.jsx': entry,
      'src/Chip.jsx': chip,
      'src/styles/index.css': css,
    },
  };
}
