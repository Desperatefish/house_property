/**
 * 兰空图床（Lsky Pro v2）客户端封装
 * 仅在服务端调用，API Token 与地址保存在环境变量中，绝不暴露给前端。
 */

function getConfig() {
  const baseUrl = String(process.env.LSKY_BASE_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.LSKY_TOKEN || '').trim();
  return { baseUrl, token };
}

function isConfigured() {
  const { baseUrl, token } = getConfig();
  return Boolean(baseUrl && token);
}

/**
 * 上传单张图片到兰空图床
 * @param {object} opts
 * @param {Buffer} opts.buffer 图片二进制数据
 * @param {string} [opts.filename] 文件名（需包含有效图片扩展名）
 * @param {string} [opts.mimetype] MIME 类型
 * @param {Function} [fetchImpl] 可注入的 fetch 实现（用于测试）
 */
async function uploadPhoto({ buffer, filename = 'photo.jpg', mimetype = 'image/jpeg' }, fetchImpl = global.fetch) {
  const { baseUrl, token } = getConfig();
  if (!baseUrl || !token) {
    throw new Error('未配置兰空图床 LSKY_BASE_URL 或 LSKY_TOKEN');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('图片内容为空');
  }

  const form = new FormData();
  const blob = new Blob([buffer], { type: mimetype || 'image/jpeg' });
  form.append('file', blob, filename || 'photo.jpg');

  const res = await fetchImpl(`${baseUrl}/api/v1/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json'
    },
    body: form
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || !json.status || !json.data) {
    const msg = (json && (json.message || json.error)) || `图床上传失败 (${res.status})`;
    throw new Error(msg);
  }

  const d = json.data;
  const url = (d.links && d.links.url) || d.url || '';
  if (!url || !d.key) {
    throw new Error('图床返回数据缺少图片地址或 key');
  }

  return {
    key: String(d.key),
    url: String(url),
    thumbnailUrl: String((d.links && d.links.thumbnail_url) || url),
    originName: String(d.origin_name || filename || ''),
    sizeKb: Number(d.size) || Math.round((buffer.length / 1024) * 100) / 100
  };
}

/**
 * 从兰空图床删除指定 key 的图片
 * @param {string} key 兰空图片 key
 * @param {object} [opts]
 * @param {boolean} [opts.ignoreMissing=true] 图片若已不在图床上是否视为成功
 * @param {Function} [opts.fetchImpl=global.fetch]
 */
async function deletePhoto(key, { ignoreMissing = true, fetchImpl = global.fetch } = {}) {
  const { baseUrl, token } = getConfig();
  if (!baseUrl || !token || !key) {
    return { ok: false, skipped: true };
  }

  const res = await fetchImpl(`${baseUrl}/api/v1/images/${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json'
    }
  });

  const json = await res.json().catch(() => null);
  if (res.ok && json && json.status) {
    return { ok: true };
  }

  const msg = String((json && json.message) || '');
  if (ignoreMissing && (res.status === 404 || /不存在|not found/i.test(msg))) {
    return { ok: true, missing: true };
  }

  throw new Error(msg || `图床删除失败 (${res.status})`);
}

module.exports = {
  getConfig,
  isConfigured,
  uploadPhoto,
  deletePhoto
};
