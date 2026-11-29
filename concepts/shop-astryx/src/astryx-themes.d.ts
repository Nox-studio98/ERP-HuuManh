import type {ComponentProps} from 'react';
import type {Theme} from '@astryxdesign/core/theme';
export const themes: Record<string, ComponentProps<typeof Theme>['theme']>;
export const defaultThemeSlug: string;
