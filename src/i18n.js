import { buildLangObject } from './utils/i18n';

export const getLang = (language = 'ID') => buildLangObject(language);
