import { useEffect, useState } from 'react';
import { Alert, Button, Input, Segmented, Select, Space, Switch, Tabs, Typography } from 'antd';
import {
  DEFAULT_SETTINGS,
  THEME_PRESETS,
  useAppSettings,
  type LibScriptConfig,
  type Mode,
  type RemoteConfig,
  type SettingsState,
} from './app-settings';
import './settings-page.css';

const { TextArea } = Input;
const { Title, Text, Paragraph } = Typography;

const TEXT = {
  'zh-CN': {
    title: '设置',
    back: '返回工作台',
    save: '保存设置',
    reset: '恢复默认',
    saved: '设置已保存',
    savedHint: '远程组件与 libs 配置已立即生效',
    resetDone: '已恢复默认设置',
    general: '常规',
    remotes: '远程组件',
    libs: '工具库 libs',
    defaultMode: '默认运行模式',
    defaultModeHint: '启动时进入的环境；工作台顶部仍可临时切换',
    trusted: '可信模式',
    sandbox: 'iframe 安全模式',
    language: '界面语言',
    themeColor: '主题色',
    remotesLabel: '远程组件注册表（remotes）',
    remotesHint: 'JSON 对象，键为 remote 名，值可含 url / tpl / defaultVersion / configUrl',
    moduleUrlsLabel: '模块映射（loadModule）',
    moduleUrlsHint: 'JSON 对象，键为 scope token（如 components-core:FormInfo），值为 ESM 模块 URL',
    builtinLibs: '内置工具库',
    customLibsLabel: '自定义脚本库',
    customLibsHint: 'JSON 数组，每项含 name、url、可选 global（脚本挂载到 window 的全局变量名）',
    invalidJson: 'JSON 格式有误',
  },
  'en-US': {
    title: 'Settings',
    back: 'Back to workspace',
    save: 'Save settings',
    reset: 'Reset to defaults',
    saved: 'Settings saved',
    savedHint: 'Remote components and libs are applied immediately',
    resetDone: 'Restored default settings',
    general: 'General',
    remotes: 'Remote components',
    libs: 'Libraries (libs)',
    defaultMode: 'Default runtime mode',
    defaultModeHint: 'Environment used on launch; you can still switch temporarily in the toolbar',
    trusted: 'Trusted',
    sandbox: 'Sandbox iframe',
    language: 'Language',
    themeColor: 'Theme color',
    remotesLabel: 'Remote registry (remotes)',
    remotesHint: 'JSON object keyed by remote name; values may include url / tpl / defaultVersion / configUrl',
    moduleUrlsLabel: 'Module map (loadModule)',
    moduleUrlsHint: 'JSON object mapping scope tokens (e.g. components-core:FormInfo) to ESM module URLs',
    builtinLibs: 'Built-in libraries',
    customLibsLabel: 'Custom script libraries',
    customLibsHint: 'JSON array of { name, url, global? } where global is the window variable exposed by the script',
    invalidJson: 'Invalid JSON',
  },
} as const;

type JsonField = 'remotes' | 'moduleUrls' | 'customLibs';

function stringify(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function parseJson<T>(text: string): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export default function SettingsPage({ onBack }: { onBack: () => void }) {
  const { settings, locale, setLocale, setThemeColor, setDefaultMode, updateSettings, resetSettings } = useAppSettings();
  const t = TEXT[locale];

  const [drafts, setDrafts] = useState<Record<JsonField, string>>(() => ({
    remotes: stringify(settings.remotes),
    moduleUrls: stringify(settings.moduleUrls),
    customLibs: stringify(settings.customLibs),
  }));
  const [errors, setErrors] = useState<Partial<Record<JsonField, string>>>({});
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setDrafts({
      remotes: stringify(settings.remotes),
      moduleUrls: stringify(settings.moduleUrls),
      customLibs: stringify(settings.customLibs),
    });
    setErrors({});
  }, [settings.remotes, settings.moduleUrls, settings.customLibs]);

  const onDraftChange = (field: JsonField, value: string) => {
    setDrafts(prev => ({ ...prev, [field]: value }));
    setNotice('');
    const parsed = parseJson(value);
    setErrors(prev => ({ ...prev, [field]: parsed.ok ? undefined : t.invalidJson }));
  };

  const handleSave = () => {
    const remotes = parseJson<Record<string, RemoteConfig>>(drafts.remotes);
    const moduleUrls = parseJson<Record<string, string>>(drafts.moduleUrls);
    const customLibs = parseJson<LibScriptConfig[]>(drafts.customLibs);
    const nextErrors: Partial<Record<JsonField, string>> = {};
    if (!remotes.ok || !remotes.value || typeof remotes.value !== 'object' || Array.isArray(remotes.value)) {
      nextErrors.remotes = t.invalidJson;
    }
    if (!moduleUrls.ok || !moduleUrls.value || typeof moduleUrls.value !== 'object' || Array.isArray(moduleUrls.value)) {
      nextErrors.moduleUrls = t.invalidJson;
    }
    if (!customLibs.ok || !Array.isArray(customLibs.value)) {
      nextErrors.customLibs = t.invalidJson;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length || !remotes.ok || !moduleUrls.ok || !customLibs.ok) return;

    const patch: Partial<SettingsState> = {
      remotes: remotes.value as Record<string, RemoteConfig>,
      moduleUrls: moduleUrls.value as Record<string, string>,
      customLibs: customLibs.value as LibScriptConfig[],
    };
    updateSettings(patch);
    setNotice(t.saved);
  };

  const handleReset = () => {
    resetSettings();
    setDrafts({
      remotes: stringify(DEFAULT_SETTINGS.remotes),
      moduleUrls: stringify(DEFAULT_SETTINGS.moduleUrls),
      customLibs: stringify(DEFAULT_SETTINGS.customLibs),
    });
    setErrors({});
    setNotice(t.resetDone);
  };

  const jsonField = (field: JsonField, label: string, hint: string) => (
    <div className="setting-field">
      <Text strong>{label}</Text>
      <Paragraph type="secondary" className="setting-hint">{hint}</Paragraph>
      <TextArea
        rows={field === 'remotes' ? 7 : 5}
        value={drafts[field]}
        status={errors[field] ? 'error' : undefined}
        onChange={e => onDraftChange(field, e.target.value)}
        spellCheck={false}
        className="setting-json"
      />
      {errors[field] && <Text type="danger" className="setting-error">{errors[field]}</Text>}
    </div>
  );

  return (
    <div className="settings-page">
      <div className="settings-header">
        <Space>
          <Button onClick={onBack}>{t.back}</Button>
          <Title level={5} style={{ margin: 0 }}>{t.title}</Title>
        </Space>
        <Space>
          {notice && <Text type="success">{notice}</Text>}
          <Button onClick={handleReset}>{t.reset}</Button>
          <Button type="primary" onClick={handleSave}>{t.save}</Button>
        </Space>
      </div>
      <div className="settings-body">
        <Tabs
          items={[
            {
              key: 'general',
              label: t.general,
              children: (
                <div className="settings-section">
                  <div className="setting-field">
                    <Text strong>{t.defaultMode}</Text>
                    <Paragraph type="secondary" className="setting-hint">{t.defaultModeHint}</Paragraph>
                    <Segmented
                      value={settings.defaultMode}
                      onChange={value => { setDefaultMode(value as Mode); setNotice(''); }}
                      options={[
                        { label: t.trusted, value: 'trusted' },
                        { label: t.sandbox, value: 'sandbox' },
                      ]}
                    />
                  </div>
                  <div className="setting-field">
                    <Text strong>{t.language}</Text>
                    <Select
                      value={locale}
                      onChange={value => { setLocale(value); setNotice(''); }}
                      style={{ width: 160 }}
                      options={[
                        { label: '中文', value: 'zh-CN' },
                        { label: 'English', value: 'en-US' },
                      ]}
                    />
                  </div>
                  <div className="setting-field">
                    <Text strong>{t.themeColor}</Text>
                    <div className="theme-swatches">
                      {THEME_PRESETS.map(item => (
                        <button
                          key={item.value}
                          type="button"
                          className={`swatch ${settings.themeColor.toLowerCase() === item.value.toLowerCase() ? 'active' : ''}`}
                          style={{ backgroundColor: item.value }}
                          title={item.label}
                          aria-label={item.label}
                          onClick={() => { setThemeColor(item.value); setNotice(''); }}
                        />
                      ))}
                      <input
                        type="color"
                        className="color-picker"
                        value={settings.themeColor}
                        aria-label={t.themeColor}
                        onChange={e => { setThemeColor(e.target.value); setNotice(''); }}
                      />
                    </div>
                  </div>
                </div>
              ),
            },
            {
              key: 'remotes',
              label: t.remotes,
              children: (
                <div className="settings-section">
                  {jsonField('remotes', t.remotesLabel, t.remotesHint)}
                  {jsonField('moduleUrls', t.moduleUrlsLabel, t.moduleUrlsHint)}
                  <Alert type="info" showIcon message={t.savedHint} />
                </div>
              ),
            },
            {
              key: 'libs',
              label: t.libs,
              children: (
                <div className="settings-section">
                  <div className="setting-field">
                    <Text strong>{t.builtinLibs}</Text>
                    <Space size={24}>
                      <Space>
                        <Switch
                          checked={settings.builtinLibs.lodash}
                          onChange={checked => updateSettings({ builtinLibs: { ...settings.builtinLibs, lodash: checked } })}
                        />
                        <Text>lodash</Text>
                      </Space>
                      <Space>
                        <Switch
                          checked={settings.builtinLibs.dayjs}
                          onChange={checked => updateSettings({ builtinLibs: { ...settings.builtinLibs, dayjs: checked } })}
                        />
                        <Text>dayjs</Text>
                      </Space>
                    </Space>
                  </div>
                  {jsonField('customLibs', t.customLibsLabel, t.customLibsHint)}
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
