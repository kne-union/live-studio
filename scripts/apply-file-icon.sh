#!/usr/bin/env bash
# tinyjs build 未暴露独立的文件类型图标配置；构建后为 .live 文档类型注入 icns 并重新 ad-hoc 签名
set -euo pipefail

APP="${1:-dist/Live Studio.app}"
ICON="${2:-assets/live-file.icns}"

if [ ! -d "$APP" ]; then echo "app not found: $APP" >&2; exit 1; fi
if [ ! -f "$ICON" ]; then echo "icon not found: $ICON" >&2; exit 1; fi

cp "$ICON" "$APP/Contents/Resources/live-file-v3.icns"

python3 - "$APP/Contents/Info.plist" <<'PY'
import plistlib, sys
path = sys.argv[1]
with open(path, 'rb') as f:
    data = plistlib.load(f)
# 声明导出 UTI，避免与其他声称 .live 的旧版本抢占动态 UTI 与文档图标
data['UTExportedTypeDeclarations'] = [{
    'UTTypeIdentifier': 'io.live.studio.live-file',
    'UTTypeDescription': 'Live Studio Document',
    'UTTypeConformsTo': ['public.data'],
    'UTTypeTagSpecification': {
        'public.filename-extension': ['live'],
    },
}]
for item in data.get('CFBundleDocumentTypes', []):
    if 'live' in item.get('CFBundleTypeExtensions', []):
        item['CFBundleTypeIconFile'] = 'live-file-v3'
        item['LSItemContentTypes'] = ['io.live.studio.live-file']
        item['LSHandlerRank'] = 'Owner'
with open(path, 'wb') as f:
    plistlib.dump(data, f, fmt=plistlib.FMT_XML)
PY

codesign --force --deep --sign - "$APP"
echo "applied .live file icon: $APP"
