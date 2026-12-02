import { z } from 'zod';

export const themeIdSchema = z.enum(['default', 'fresh', 'dark', 'classic', 'sand']);
export type ThemeId = z.infer<typeof themeIdSchema>;
export const THEME_STORAGE_KEY = 'theme';

export const themes = {
  default: {
    label: '默认', description: '雾蓝 · 干净明亮', scheme: 'light',
    colors: {
      panel: '#f7f9ff', border: '#c6d2e5', text: '#233654', muted: '#526685', subtle: '#60728c',
      field: '#ffffff', fieldBorder: '#94a9c6', accent: '#315f9b', ring: '#315f9b24',
      hover: '#e4ecfa', active: '#d9e7fc', activeText: '#204e89', activeBorder: '#91b2df',
      error: '#a62d34', shadow: '#1830502b', match: '#d1e8ff', matchText: '#143452', current: '#285da8', currentText: '#ffffff'
    }
  },
  fresh: {
    label: '清新', description: '薄荷 · 轻盈舒适', scheme: 'light',
    colors: {
      panel: '#f0faf5', border: '#b6d6c7', text: '#193d30', muted: '#466b59', subtle: '#547462',
      field: '#ffffff', fieldBorder: '#8bb69f', accent: '#206347', ring: '#2c805324',
      hover: '#dcefe3', active: '#d0ebda', activeText: '#155135', activeBorder: '#82b698',
      error: '#a13036', shadow: '#133b292b', match: '#c9edce', matchText: '#184529', current: '#226b47', currentText: '#ffffff'
    }
  },
  dark: {
    label: '暗黑', description: '石墨 · 专注夜读', scheme: 'dark',
    colors: {
      panel: '#20252c', border: '#46515f', text: '#eef2f8', muted: '#b6c1d0', subtle: '#a0aec0',
      field: '#151a21', fieldBorder: '#627188', accent: '#accbff', ring: '#accbff28',
      hover: '#354151', active: '#304b70', activeText: '#dbeaff', activeBorder: '#6f93c5',
      error: '#ffb5b5', shadow: '#00000055', match: '#bdd6ff', matchText: '#192e4d', current: '#f3af63', currentText: '#35230e'
    }
  },
  classic: {
    label: '经典', description: '黑金 · 复古终端', scheme: 'dark',
    colors: {
      panel: '#23221d', border: '#635b3b', text: '#fff6d9', muted: '#d0c5a0', subtle: '#b9ae88',
      field: '#15150f', fieldBorder: '#8e8050', accent: '#f2d477', ring: '#f2d47728',
      hover: '#45402d', active: '#514725', activeText: '#ffe8a3', activeBorder: '#a48b42',
      error: '#ffb1a0', shadow: '#1d180f55', match: '#ffe189', matchText: '#352b0c', current: '#ee8e44', currentText: '#301c0d'
    }
  },
  sand: {
    label: '暖砂', description: '米杏 · 温润纸感', scheme: 'light',
    colors: {
      panel: '#fbf4e9', border: '#dac5a8', text: '#513a29', muted: '#7b6048', subtle: '#82674d',
      field: '#fffdf8', fieldBorder: '#b89b76', accent: '#8b502f', ring: '#a0613524',
      hover: '#efe0ca', active: '#f0dbc1', activeText: '#714022', activeBorder: '#c39a6f',
      error: '#a12d35', shadow: '#50321b30', match: '#f3dfb4', matchText: '#523615', current: '#975330', currentText: '#fffaf1'
    }
  }
} as const;

export function resolveTheme(value: unknown): ThemeId {
  const parsed = themeIdSchema.safeParse(value);
  return parsed.success ? parsed.data : 'default';
}
