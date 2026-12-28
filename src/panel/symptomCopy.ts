import type { SymptomId } from '../shared/ai';

export const SYMPTOM_COPY: Record<SymptomId, { title: string; check: string }> = {
  'seam-wavy': { title: '카라가 붙는 선이 울거나 늘어나요', check: '달림선의 설계와 봉제 중 늘어남 확인' },
  'collar-tip-drops': { title: '카라 끝만 아래로 떨어져요', check: '카라 끝의 형태와 보강 상태를 확인하세요.' },
  'collar-stands-away': { title: '카라 전체가 목에서 떠요', check: '카라가 붙는 각도와 받침 구조를 확인하세요.' },
  'collar-sags-over-time': { title: '입다 보면 카라가 처져요', check: '카라 원단을 늘린 뒤 원래 길이로 돌아오는지 확인하세요.' },
};
