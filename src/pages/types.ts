import type { Place, RatingsMap } from '../types';
import type { SourceMeans } from '../lib/rating';
import type { Visits } from '../lib/visits';

/** 메뉴에서 여는 화면이 함께 받는 것 */
export interface PageProps {
  desktop: boolean;
  /** 가게 정보가 위에 열려 있어 잠시 가린 상태 */
  hidden: boolean;
  onBack: () => void;
  /** list 는 이 화면에서 보던 목록. 이전, 다음이 그 안에서 움직인다. */
  onOpenPlace: (place: Place, list: Place[]) => void;
  /** 지도에 이 가게들이 다 보이게 맞추고 화면을 닫는다 */
  onShowOnMap: (places: Place[]) => void;
  ratings: RatingsMap;
  means: SourceMeans;
  visits: Visits;
  showGoogle: boolean;
}
