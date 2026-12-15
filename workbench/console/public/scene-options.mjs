import {studio} from './studio-runtime.mjs';
import {normalizeDesktopPreferences} from './uv-selection-geometry.mjs';

export const sceneOptions=(raw={})=>normalizeDesktopPreferences('display',raw&&typeof raw==='object'&&!Array.isArray(raw)?
  {backgroundColor:studio.background,backgroundTop:studio.backgroundTop,...raw}:raw);
export const SCENE_DEFAULTS=Object.freeze(sceneOptions());
