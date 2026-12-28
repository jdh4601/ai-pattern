import { readdirSync } from 'node:fs';
import path from 'node:path';

import { ANALYSIS_SYSTEM, SOLUTION_SYSTEM } from './prompt';
import { loadKnowledge } from './rules';

/** Every term of the sewing vocabulary the user provided. */
const TERMS = [
  '우라', '다대결', '요꼬결', '바이어스결', '데끼', '와끼', '해리', '랍바', '인심', '아웃심', '너치', '낫찌',
  '이세', '노바시', '요크', '사이바', '비리', '파카링', '찐빠', '나나', 'QQ', '바텍', '오버록',
  '단작', '낸단', '견보루', '비죠', '히요꼬', '후라쉬', '무까데', '미까시', '게다까시',
  '후다', '구찌', '학고', '가자리', '아웃포켓', '쪽마루', '오비', '뎅고', '마이다대', '시리', '립',
  '맞트임', '겹트임', '외주름', '맞주름', '마꾸라지', '이밴드', '봉제사', '카브라',
  '말아박기', '미스마끼', '스쿠이', '오무데', '미미지', '고다찌', '시아게', '우아', '시다', '에리', '지에리', '아시',
];

it('hands every file of the knowledge folder to the AI', () => {
  const files = readdirSync(path.join(__dirname, 'knowledge')).filter((name) => name.endsWith('.md'));
  expect(files.length).toBeGreaterThanOrEqual(2);
  expect(loadKnowledge().match(/^# /gm)).toHaveLength(files.length);
});

it.each([['analysis', ANALYSIS_SYSTEM], ['solution', SOLUTION_SYSTEM]])('the %s prompt holds the knowledge', (_, prompt) => {
  expect(prompt).toContain(loadKnowledge());
});

it.each(TERMS)('the glossary explains %s', (term) => {
  const row = loadKnowledge().split('\n').find((line) => line.startsWith('|') && line.split('|')[1]?.split(/[/,]/).some((name) => name.trim() === term));
  expect(row?.split('|')[2]?.trim()).toBeTruthy();
});

it('says that the rules of the app come before general knowledge', () => {
  expect(ANALYSIS_SYSTEM).toContain('규칙과 지식이 다르면 규칙을 따른다');
});
