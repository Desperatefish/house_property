/**
 * 地图渲染引擎：优先高德地图 JS API 2.0（清新浅色主题，道路水系地铁更清晰），
 * 未配置 AMAP_JS_KEY 或加载失败时自动降级为本地 Leaflet + 高德公开矢量瓦片（GCJ-02 坐标系一致）。
 */
(function (global) {
  const NANJING_CENTER = [118.828, 31.935]; // [lng, lat] 默认聚焦江宁核心区

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[data-src="${src}"]`);
      if (existing) {
        if (global.AMap) resolve();
        else existing.addEventListener('load', resolve, { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.dataset.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('高德 JS API 加载失败'));
      document.head.appendChild(s);
    });
  }

  async function ensureMapSdk(config) {
    if (config && config.amapJsKey) {
      try {
        if (config.amapJsSecurity) {
          global._AMapSecurityConfig = { securityJsCode: config.amapJsSecurity };
        }
        if (!global.AMap) {
          await loadScript(`https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.amapJsKey)}`);
        }
        if (global.AMap) return 'amap';
      } catch (err) {
        console.warn('AMap JS API fallback to Leaflet:', err.message);
      }
    }
    return global.L ? 'leaflet' : 'none';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  class DualMapInstance {
    constructor(containerId, sdkMode, options = {}) {
      this.containerId = containerId;
      this.sdkMode = sdkMode;
      this.options = options;
      this.map = null;
      this.markers = [];
      this.polylines = [];
      this.clickHandler = null;
      this._init();
    }

    _init() {
      const el = document.getElementById(this.containerId);
      if (!el) return;
      const center = this.options.center || NANJING_CENTER;
      const zoom = this.options.zoom || 12;

      if (this.sdkMode === 'amap' && global.AMap) {
        this.map = new global.AMap.Map(this.containerId, {
          zoom,
          center,
          mapStyle: `amap://styles/${this.options.mapStyle || 'fresh'}`,
          viewMode: '2D'
        });
        this.map.on('click', (e) => {
          if (this.clickHandler && e?.lnglat) {
            this.clickHandler(e.lnglat.getLng(), e.lnglat.getLat());
          }
        });
      } else if (global.L) {
        this.map = global.L.map(this.containerId, {
          center: [center[1], center[0]],
          zoom,
          zoomControl: true,
          attributionControl: false
        });
        // 使用高德标准浅色矢量瓦片，保持 GCJ-02 坐标一致
        const tileLayer = global.L.tileLayer(
          'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
          {
            subdomains: '1234',
            maxZoom: 18,
            minZoom: 9
          }
        );
        tileLayer.addTo(this.map);
        this.map.on('click', (e) => {
          if (this.clickHandler && e?.latlng) {
            this.clickHandler(e.latlng.lng, e.latlng.lat);
          }
        });
      }
    }

    onClick(fn) {
      this.clickHandler = fn;
    }

    setStyle(styleName) {
      if (this.sdkMode === 'amap' && this.map && this.map.setMapStyle) {
        this.map.setMapStyle(`amap://styles/${styleName}`);
      }
    }

    resize() {
      if (!this.map) return;
      if (this.sdkMode === 'amap') {
        this.map.resize();
      } else if (this.map.invalidateSize) {
        setTimeout(() => this.map.invalidateSize(), 60);
      }
    }

    clearOverlays() {
      if (!this.map) return;
      if (this.sdkMode === 'amap') {
        if (this.markers.length) this.map.remove(this.markers);
        if (this.polylines.length) this.map.remove(this.polylines);
      } else {
        this.markers.forEach((m) => m.remove());
        this.polylines.forEach((p) => p.remove());
      }
      this.markers = [];
      this.polylines = [];
    }

    setView(lng, lat, zoom = 14) {
      if (!this.map || !Number.isFinite(lng) || !Number.isFinite(lat)) return;
      if (this.sdkMode === 'amap') {
        this.map.setZoomAndCenter(zoom, [lng, lat]);
      } else {
        this.map.setView([lat, lng], zoom);
      }
    }

    fitPoints(points, maxZoom = 14) {
      const valid = (points || []).filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat));
      if (!this.map || valid.length === 0) return;
      if (valid.length === 1) {
        this.setView(valid[0].lng, valid[0].lat, Math.min(13, maxZoom));
        return;
      }
      if (this.sdkMode === 'amap') {
        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        valid.forEach((p) => {
          if (p.lng < minLng) minLng = p.lng;
          if (p.lng > maxLng) maxLng = p.lng;
          if (p.lat < minLat) minLat = p.lat;
          if (p.lat > maxLat) maxLat = p.lat;
        });
        const bounds = new global.AMap.Bounds([minLng, minLat], [maxLng, maxLat]);
        this.map.setBounds(bounds, true, [64, 64, 64, 64]);
        if (typeof this.map.getZoom === 'function' && this.map.getZoom() > maxZoom) {
          this.map.setZoom(maxZoom);
        }
      } else {
        const bounds = global.L.latLngBounds(valid.map((p) => [p.lat, p.lng]));
        this.map.fitBounds(bounds, { padding: [50, 50], maxZoom });
      }
    }

    addHtmlMarker({ lng, lat, html, zIndex = 10, onClick }) {
      if (!this.map || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
      if (this.sdkMode === 'amap') {
        const marker = new global.AMap.Marker({
          position: [lng, lat],
          content: html,
          offset: new global.AMap.Pixel(0, 0),
          zIndex
        });
        if (onClick) marker.on('click', onClick);
        this.map.add(marker);
        this.markers.push(marker);
        return marker;
      } else {
        const icon = global.L.divIcon({
          className: 'custom-map-pin',
          html,
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        });
        const marker = global.L.marker([lat, lng], { icon, zIndexOffset: zIndex * 10 }).addTo(this.map);
        if (onClick) marker.on('click', onClick);
        this.markers.push(marker);
        return marker;
      }
    }

    addLine({ from, to, color = '#3b82f6', label = '' }) {
      if (!this.map) return null;
      if (this.sdkMode === 'amap') {
        const line = new global.AMap.Polyline({
          path: [
            [from.lng, from.lat],
            [to.lng, to.lat]
          ],
          strokeColor: color,
          strokeWeight: 2,
          strokeOpacity: 0.78,
          strokeStyle: 'dashed'
        });
        this.map.add(line);
        this.polylines.push(line);

        if (label) {
          const midLng = (from.lng + to.lng) / 2;
          const midLat = (from.lat + to.lat) / 2;
          this.addHtmlMarker({
            lng: midLng,
            lat: midLat,
            zIndex: 30,
            html: `<div class="map-line-label" style="border-color:${escapeHtml(color)}">${escapeHtml(label)}</div>`
          });
        }
        return line;
      } else {
        const line = global.L.polyline(
          [
            [from.lat, from.lng],
            [to.lat, to.lng]
          ],
          { color, weight: 2, opacity: 0.8, dashArray: '6 5' }
        ).addTo(this.map);
        this.polylines.push(line);

        if (label) {
          const midLng = (from.lng + to.lng) / 2;
          const midLat = (from.lat + to.lat) / 2;
          this.addHtmlMarker({
            lng: midLng,
            lat: midLat,
            zIndex: 30,
            html: `<div class="map-line-label" style="border-color:${escapeHtml(color)}">${escapeHtml(label)}</div>`
          });
        }
        return line;
      }
    }
  }

  global.HouseMapEngine = {
    NANJING_CENTER,
    ensureMapSdk,
    DualMapInstance,
    escapeHtml
  };
})(window);
