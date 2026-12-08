'use strict';

/* Keys that control plugin behavior rather than image-generation parameters.
 * Presets must not capture or apply these: the message hook reads them from
 * the native config, so a preset override would make the hook and the
 * generator disagree. Keep provider URLs/models/extra params in presets. */
const PRESET_EXCLUDED = new Set([
  'enabled',
  'autoGenerate',
  'autoIllustrate',
  'autoIllustrateMode',
  'autoInstruction',
  'autoIllustrateStyle',
  'promptSource',
  'startTag',
  'endTag',
  'maxImages',
  'worldbookName',
  'worldbookContent',
  'worldbookDepth',
  'worldbookAutoLink',
  'plannerMode',
  'plannerUrl',
  'plannerKey',
  'plannerModel',
  'plannerTimeout',
  'floatEnabled',
  'floatHeight',
  'floatTop',
  'floatFit',
  'floatReserve',
  'presets',
  'activePreset',
]);

const SECRET_KEY_RE = /key|token|auth|password|secret|presets/i;

function isPresetKey(key) {
  return typeof key === 'string' && !PRESET_EXCLUDED.has(key) && !SECRET_KEY_RE.test(key);
}

module.exports = { PRESET_EXCLUDED, SECRET_KEY_RE, isPresetKey };
