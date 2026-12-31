import { stringifyManifest } from '@kne/live-package';

export type StarterLocale = 'zh-CN' | 'en-US';

const STARTER_TEXT: Record<StarterLocale, {
  description: string;
  title: string;
  subtitle: string;
  tags: string[];
  formatTitle: string;
  formatItems: string[];
  foot: string;
  readme: string;
}> = {
  'zh-CN': {
    description: 'Live Component 起步模板：欢迎卡片示例与 .live 功能说明',
    title: '你好，Live Component',
    subtitle: '编辑源码即可实时预览；样式、子组件与资源都打包在这一个 .live 文件里。',
    tags: ['单文件封装', '免构建', '样式隔离', '沙箱运行'],
    formatTitle: '.live 组件是什么',
    formatItems: [
      '单文件即组件：清单、源码、样式与资源全部打包在一个 .live 文件里',
      '实时预览：编辑即生效，支持子组件拆分与明暗主题自适应',
      '可扩展：可组合远程组件与工具库，也支持本地 AI 通过 MCP 生成和编辑',
    ],
    foot: '在「设置」中可配置远程组件、工具库与本地 MCP',
    readme: `# StarterCard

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
`
  },
  'en-US': {
    description: 'Live Component starter template: welcome card example and .live capabilities',
    title: 'Hello, Live Component',
    subtitle: 'Edit the source for instant preview; styles, sub-components and assets all live in this single .live file.',
    tags: ['Single-file', 'No build', 'Scoped CSS', 'Sandboxed'],
    formatTitle: 'What is a .live component',
    formatItems: [
      'Single-file component: manifest, source, styles and assets all packed into one .live file',
      'Live preview: edits apply instantly, with sub-components and light/dark theme support',
      'Extensible: compose remote components and libraries, and let local AI create or edit via MCP',
    ],
    foot: 'Configure remote components, libraries and the local MCP server in Settings',
    readme: `# StarterCard

Live Component (\`.live\`) starter template: a self-contained React component package.

## What it does

- Single-file component: manifest, source, styles and assets all live in one \`.live\` file
- Live preview: edits apply instantly in Live Studio, with sub-components and light/dark theme support
- Extensible: compose remote components and libraries, and let local AI agents create and edit via MCP

## Files

- \`manifest.json\`: component manifest and configurable props (title, subtitle, accent, tags)
- \`src/index.jsx\`: welcome card entry
- \`src/Chip.jsx\`: tag sub-component
- \`src/styles/index.css\`: card styles
`
  },
};

/**
 * 新建文件时使用的起步模板：
 * 一张简洁的欢迎卡片，演示 props、子组件、样式三类基础能力，便于直接在此基础上修改。
 * 文案随界面语言（zh-CN / en-US）切换。
 */
export function createStarterPackage(locale: StarterLocale = 'zh-CN'): { manifest: Record<string, unknown>; files: Record<string, string> } {
  const text = STARTER_TEXT[locale] || STARTER_TEXT['zh-CN'];
  const manifest = {
    specVersion: '1.0.0',
    name: 'StarterCard',
    displayName: 'Live Starter',
    version: '1.0.0',
    description: text.description,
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
          title: { type: 'string', default: text.title },
          subtitle: {
            type: 'string',
            default: text.subtitle,
          },
          accent: { type: 'string', default: '#22c3e6' },
          tags: {
            type: 'array',
            items: { type: 'string' },
            default: text.tags,
          },
        },
      },
      defaults: {
        title: text.title,
        subtitle: text.subtitle,
        accent: '#22c3e6',
        tags: text.tags,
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
    <div className="starter-format-title">${text.formatTitle}</div>
    <ul className="starter-format-list">
${text.formatItems.map(item => `      <li>${item}</li>`).join('\n')}
    </ul>
  </div>
  <div className="starter-foot">
    <span className="starter-dot" aria-hidden="true" />
    ${text.foot}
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

  const readme = text.readme;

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
