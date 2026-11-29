// The huyhung theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in huyhung.settings.json and the generated huyhung.settings.ts;
// change them with `astryx experimental theme editor set huyhung ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {huyhungSettings} from './huyhung.settings';

export const huyhungTheme = defineTheme({
  extends: huyhungSettings,
  name: 'huyhung',
});
