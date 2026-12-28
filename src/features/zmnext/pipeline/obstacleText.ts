import type { TFunction } from 'i18next';
import type { Obstacle } from './notes';

export function obstacleText(o: Obstacle, t: TFunction): string {
  return o === 'size'
    ? t("It needs to be told the size of its pictures, and this zm-api doesn't do that yet.")
    : t("It needs a model of its own, and this server doesn't have one.");
}
