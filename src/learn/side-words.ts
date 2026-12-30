import { t } from '../ui'
import type { Tip } from './side-tips'

const movement = (turn: string) => ({
  "x'": t('Tip the top towards you', 'Kipp die Oberseite zu dir'),
  x: t('Tip the top away from you', 'Kipp die Oberseite von dir weg'),
  z: t('Tip the top to the right', 'Kipp die Oberseite nach rechts'),
  "z'": t('Tip the top to the left', 'Kipp die Oberseite nach links'),
  y: t('Turn the front to the left', 'Dreh die Vorderseite nach links'),
  "y'": t('Turn the front to the right', 'Dreh die Vorderseite nach rechts'),
  y2: t('Turn the whole cube around', 'Dreh den ganzen Würfel herum'),
  x2: t('Turn the whole cube upside down', 'Stell den ganzen Würfel auf den Kopf'),
})[turn]

const sideName = (side: string) => ({
  U: t('the top', 'die Oberseite'), D: t('the bottom', 'die Unterseite'), F: t('the front', 'die Vorderseite'),
  B: t('the back', 'die Rückseite'), R: t('the right side', 'die rechte Seite'), L: t('the left side', 'die linke Seite'),
})[side]

export const tipWords = ({ side, turn, fits, moreFront }: Tip) => moreFront
  ? t('Show more of the front to the camera.', 'Zeig der Kamera mehr von der Vorderseite.')
  : `${fits ? t('Looks right!', 'Sieht richtig aus!') : t('Turned it?', 'Schon gedreht?')} ` +
    t(`${movement(turn)} so I can see ${sideName(side)}.`, `${movement(turn)}, damit ich ${sideName(side)} sehe.`)
