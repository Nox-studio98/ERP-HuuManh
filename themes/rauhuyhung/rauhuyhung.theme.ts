// The rauhuyhung theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in rauhuyhung.settings.json and the generated rauhuyhung.settings.ts;
// change them with `astryx experimental theme editor set rauhuyhung ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {rauhuyhungSettings} from './rauhuyhung.settings';

export const rauhuyhungTheme = defineTheme({
  extends: rauhuyhungSettings,
  name: 'rauhuyhung',
});
