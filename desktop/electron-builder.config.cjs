'use strict';

/**
 * electron-builder 配置入口。
 *
 * 基础配置仍以 package.json 的 build 字段为唯一来源，这里只追加条件签名：
 * - 配置 CSC_LINK / CSC_KEY_PASSWORD 时，electron-builder 自动用 PFX 证书签名；
 * - 同时提供 AZURE_SIGN_* 四项与 AZURE_CLIENT_SECRET 时，启用 Azure Trusted Signing。
 * 没有证书时导出的配置与 package.json 完全一致，构建行为不变。
 */
const fs = require('node:fs');
const path = require('node:path');
const pkg = require('./package.json');

const config = JSON.parse(JSON.stringify(pkg.build || {}));

const bundledUe5Dir = path.join(__dirname, 'ue5-bundled');
if (fs.existsSync(bundledUe5Dir)) {
  config.extraResources = [
    ...(Array.isArray(config.extraResources) ? config.extraResources : []),
    { from: 'ue5-bundled', to: 'ue5' },
  ];
  console.log('[electron-builder] 检测到 desktop/ue5-bundled，将随包打入离线 UE 5.9 运行时 (resources/ue5)。');
}

const azure = {
  endpoint: process.env.AZURE_SIGN_ENDPOINT || '',
  codeSigningAccountName: process.env.AZURE_SIGN_ACCOUNT || '',
  certificateProfileName: process.env.AZURE_SIGN_PROFILE || '',
  publisherName: process.env.AZURE_SIGN_PUBLISHER || '',
};

if (Object.values(azure).every(Boolean)) {
  config.win = {
    ...config.win,
    azureSignOptions: azure,
  };
  console.log(`[electron-builder] Azure Trusted Signing 已启用：${azure.publisherName}`);
} else if (process.env.CSC_LINK) {
  console.log('[electron-builder] 检测到 CSC_LINK，将使用 PFX 证书签名。');
} else {
  console.log('[electron-builder] 未配置代码签名证书，构建未签名安装包。');
}

module.exports = config;
