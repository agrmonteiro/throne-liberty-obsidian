import { useLocale } from '../store/useLocale'

/** Hook que retorna a função de tradução `t` para o idioma atual */
export function useT() {
  return useLocale((s) => s.t)
}

/** Hook prático para textos bilíngues inline (PT-BR / EN) reativos ao idioma selecionado */
export function useLangText() {
  const lang = useLocale((s) => s.lang)
  const isEn = lang !== 'pt-BR'
  const tr = (pt: string, en: string) => (isEn ? en : pt)
  return { lang, isEn, tr }
}
