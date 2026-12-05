export {roverVariant} from '../../shared/contracts/rover.js';
export function chapterArt(item, sex, size, regionArt) {
  const full = item?.art;
  const femaleFull = item?.femaleArt;
  const tile = size === 'tile';
  if (sex === 'neutral' && (femaleFull || item?.femaleThumbnail)) return item?.neutralArt || regionArt;
  if (sex === 'f') {
    if (tile && item?.femaleThumbnail) return item.femaleThumbnail;
    if (femaleFull) return femaleFull;
  }
  return (tile && item?.thumbnail) || full || regionArt;
}
