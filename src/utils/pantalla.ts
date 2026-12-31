// En iOS 26, la app abierta desde la pantalla de inicio arranca más corta que la pantalla, por el alto de la barra de la hora
// (WebKit 301108): todo queda apretado y abajo sobra una franja. `index.css` hace la página del alto de la pantalla para que
// iOS la extienda; mientras eso no pase, `pantalla-corta` avisa para no dejar además el espacio de la franja de inicio.
export const mideLoQueFalta = (alto: number, ancho: number, pantalla: number): boolean => {
  const falta = pantalla - alto
  return alto > ancho && falta >= 20 && falta <= 80
}
export const vigilaPantalla = (): void => {
  if (!(window.navigator as Navigator & { standalone?: boolean }).standalone) return
  const raiz = document.documentElement
  raiz.classList.add('app-iphone')
  const mide = () => raiz.classList.toggle('pantalla-corta', mideLoQueFalta(window.innerHeight, window.innerWidth, window.screen.height))
  mide()
  window.addEventListener('resize', mide)
  window.visualViewport?.addEventListener('resize', mide)
  document.addEventListener('visibilitychange', mide)
}
