const SHORTEN = '기장을 3cm 줄여';
const shortenAnalysis = {
  conversationTitle: '재킷 기장 줄이기', heading: '몸판 기장 조정', intro: '앞판, 뒤판, 옆판의 기장을 함께 3cm 줄일 수 있습니다.',
  symptoms: [{ id: 'shorten-body', title: '몸판 기장 3cm 줄이기', summary: '밑단이 이어지는 세 조각을 함께 줄입니다.', checkPoint: '주머니와 단추 간격을 확인하세요.', canModify: true }],
  evidence: [],
};
const shortenAdvice = {
  summary: '몸판 세 조각의 기장을 함께 3cm 줄입니다.',
  proposals: [{
    adjustment: { kind: 'change-length', mm: -30, pieceNames: ['Body_Front', 'Body_Back', 'Body_Panel'] },
    title: '몸판 기장 3cm 줄이기', guide: '밑단 모양과 허리 위쪽은 유지합니다', description: ['앞판, 뒤판, 옆판을 함께 줄입니다.'],
    appliedSummary: '몸판 기장을 3cm 줄였습니다.', reason: '요청하신 양을 그대로 반영했습니다.',
  }],
  evidence: [],
};

const WIDEN = '품을 전체 4cm 늘려';
const widenAnalysis = {
  ...shortenAnalysis, conversationTitle: '재킷 품 늘리기', heading: '몸판 품 조정', intro: '몸판 품을 전체 4cm 늘릴 수 있습니다.',
  symptoms: [{ ...shortenAnalysis.symptoms[0], id: 'widen-body', title: '몸판 품 4cm 늘리기', summary: '세 조각의 옆선을 나누어 옮깁니다.' }],
};
const widenAdvice = {
  summary: '몸판 품을 전체 4cm 늘립니다.',
  proposals: [{
    ...shortenAdvice.proposals[0],
    adjustment: {
      kind: 'change-width', part: 'body', basis: 'girth', mm: 40,
      pieces: ['Body_Front', 'Body_Back', 'Body_Panel'].map((pieceName) => ({ pieceName, copies: 2 })),
    },
    title: '몸판 품 4cm 늘리기', guide: '어깨선과 목둘레는 유지합니다', description: ['좌우 두 장씩 재단한다고 보고 나누었습니다.'],
    appliedSummary: '몸판 품을 전체 4cm 늘렸습니다.',
  }],
  evidence: [],
};

const ARMHOLE = '암홀을 2cm 줄여';
const unclearAnalysis = {
  conversationTitle: '암홀 축소', heading: '암홀 축소 기준 확인', intro: '암홀을 줄이는 기준을 먼저 정해야 합니다.',
  symptoms: [{
    id: 'armhole', title: '암홀 줄이기', summary: '둘레와 깊이 중 하나를 정해야 합니다.', checkPoint: '소매산을 함께 확인하세요.', canModify: false,
    clarification: { question: '둘레와 깊이 중 무엇을 줄일까요?', options: ['둘레를 줄입니다', '깊이를 줄입니다'] },
  }],
  evidence: [],
};

const TEN = '수정안 10개';
const TWENTY = '수정안 20개';
const proposalAmounts = (count) => Array.from({ length: count }, (_, i) => 2 + i * 0.5);
const manyProposalsAdvice = (evidence, count) => ({
  summary: `카라 맞춤, 앞목 보정, 목너비 축소를 단계별 조정량으로 나누어 ${count}가지 안을 제안합니다.`,
  proposals: [
    {
      adjustment: { kind: 'match-collar', ratio: 1 },
      title: '카라 길이를 목둘레에 직접 맞춤',
      guide: '몸판은 그대로 두고 카라 길이만 목둘레에 맞춥니다',
      description: ['몸판 목둘레와 어깨선은 유지하고 카라 길이만 목둘레에 맞춥니다.'],
      appliedSummary: '카라 길이를 목둘레에 맞췄습니다.',
      reason: '몸판 변경 없이 가장 직접적으로 길이를 맞추는 안입니다.',
    },
    ...(count === 20 ? proposalAmounts(10) : [2, 3, 4, 5, 6]).map((mm) => ({
      adjustment: { kind: 'raise-front-neck', mm },
      title: `앞목 중심 ${mm}mm 올리고 카라 연동`,
      guide: `앞목을 ${mm}mm 올려 처짐을 완화합니다`,
      description: [`앞중심 목점을 ${mm}mm 올리고 카라 길이도 함께 줄입니다.`],
      appliedSummary: `앞목 깊이를 ${mm}mm 올리고 카라 길이를 연동해 보정했습니다.`,
      reason: `앞목을 ${mm}mm 높이는 단계별 비교안입니다.`,
    })),
    ...(count === 20 ? proposalAmounts(9) : [2, 3, 4, 5]).map((mm) => ({
      adjustment: { kind: 'narrow-neck', mm },
      title: `옆목너비 ${mm}mm 줄여 목둘레 축소`,
      guide: `카라는 유지하고 옆목너비를 ${mm}mm 줄입니다`,
      description: [`앞뒤 옆목점을 안쪽으로 ${mm}mm 옮겨 목둘레를 줄입니다.`],
      appliedSummary: `옆목너비를 ${mm}mm 줄였습니다.`,
      reason: `목너비를 ${mm}mm 줄이는 단계별 비교안입니다.`,
    })),
  ],
  evidence,
});

const REAL_TEMPLATE_SCENARIOS = [
  {
    trigger: '[UI2:SS17-SHOULDER]',
    id: 'ss17-shoulder',
    title: '어깨 경사 1cm 높이기',
    adjustment: { kind: 'change-shoulder-slope', mm: 10, pieceNames: ['SS17_M POLO REG FR', 'SS17_M POLO REG BK'] },
  },
  {
    trigger: '[UI2:SS17-SLEEVE]',
    id: 'ss17-sleeve',
    title: '소매 기장 2cm 줄이기',
    adjustment: { kind: 'change-length', mm: -20, pieceNames: ['SS17_M POLO REG SL1'] },
  },
  {
    trigger: '[UI2:SS17-ARMHOLE]',
    id: 'ss17-armhole',
    title: '암홀 깊이 1cm 줄이기',
    adjustment: { kind: 'change-armhole', basis: 'depth', mm: -10 },
  },
  {
    trigger: '[UI2:GMX-WIDTH]',
    id: 'gmx-width',
    title: '몸판 품 전체 2cm 늘리기',
    adjustment: {
      kind: 'change-width',
      part: 'body',
      basis: 'girth',
      mm: 20,
      pieces: [
        { pieceName: 'GMX1016S18FR', copies: 1 },
        { pieceName: 'GMX1016S18BK', copies: 1 },
      ],
    },
  },
  {
    trigger: '[UI2:GMX-COMPOUND]',
    id: 'gmx-compound',
    title: '몸판 2cm·소매 1.5cm 함께 줄이기',
    adjustment: {
      kind: 'compound',
      steps: [
        { kind: 'change-length', mm: -20, pieceNames: ['GMX1016S18FR', 'GMX1016S18BK'] },
        { kind: 'change-length', mm: -15, pieceNames: ['GMX1016S18SS', 'GMX1016S18SS1'] },
      ],
    },
  },
];

/** The same answers for every fake CLI. `prompt` names the attachments and `schema` tells which question was asked. */
export const replyTo = (prompt, schema) => {
  const attachmentIds = [...prompt.matchAll(/첨부 자료 id="([^"]+)"/g)].map(([, id]) => id);
  const evidence = attachmentIds.map((attachmentId) => ({ attachmentId, note: '메모에서 요청 내용을 확인했습니다.' }));
  const realScenario = REAL_TEMPLATE_SCENARIOS.find(({ trigger }) => prompt.includes(trigger));
  if (realScenario) {
    return schema.includes('raise-front-neck')
      ? {
          summary: `${realScenario.title} 수정안입니다.`,
          proposals: [{
            adjustment: realScenario.adjustment,
            title: realScenario.title,
            guide: '실제 원형에서 바뀐 선을 확인하세요',
            description: [`${realScenario.title}을 적용합니다.`],
            appliedSummary: `${realScenario.title}을 적용했습니다.`,
            reason: '요청한 수정을 반영했습니다.',
          }],
          evidence,
        }
      : {
          conversationTitle: realScenario.title,
          heading: realScenario.title,
          intro: `${realScenario.title}을 검토합니다.`,
          symptoms: [{
            id: realScenario.id,
            title: realScenario.title,
            summary: `${realScenario.title} 수정안을 볼 수 있습니다.`,
            checkPoint: '바뀐 선과 봉제선을 확인하세요.',
            canModify: true,
          }],
          evidence,
        };
  }
  if (prompt.includes(ARMHOLE) && !prompt.includes('→ 깊이')) return unclearAnalysis;
  if (prompt.includes(WIDEN)) return schema.includes('raise-front-neck') ? widenAdvice : widenAnalysis;
  if (prompt.includes(SHORTEN)) return schema.includes('raise-front-neck') ? shortenAdvice : shortenAnalysis;
  if (prompt.includes(TWENTY) && schema.includes('raise-front-neck')) return manyProposalsAdvice(evidence, 20);
  if (prompt.includes(TEN) && schema.includes('raise-front-neck')) return manyProposalsAdvice(evidence, 10);
  return schema.includes('raise-front-neck')
    ? {
        summary: '현재 목둘레가 카라보다 길어 당김을 줄이거나 카라 길이를 맞추는 세 가지 안을 제안합니다.',
        proposals: [
          {
            adjustment: { kind: 'raise-front-neck', mm: 5 },
            title: '앞목 중심을 올려 카라 당김 완화',
            guide: '목둘레와 카라 차이를 유지하며 앞목을 보정합니다',
            description: ['앞중심 목점을 올려 앞목 처짐을 줄입니다.', '줄어든 목둘레에 맞춰 카라 길이도 함께 조정합니다.'],
            appliedSummary: '앞목 깊이를 올리고 카라 길이를 연동해 보정했습니다.',
            reason: '앞목이 깊어 우선 보정합니다.',
          },
          {
            adjustment: { kind: 'narrow-neck', mm: 5 },
            title: '옆목너비를 줄여 목둘레 축소',
            guide: '카라 길이를 유지하면서 목둘레 차이를 줄입니다',
            description: ['앞뒤 옆목점을 안쪽으로 옮겨 목둘레를 줄입니다.', '어깨 끝점과 암홀은 유지합니다.'],
            appliedSummary: '목너비를 줄여 목둘레와 카라 길이 차이를 좁혔습니다.',
            reason: '카라를 유지할 때 적합합니다.',
          },
          {
            adjustment: { kind: 'narrow-neck', mm: 3 },
            title: '옆목너비를 조금만 줄여 비교',
            guide: '목너비를 적게 바꿉니다',
            description: ['앞뒤 옆목점을 조금만 안쪽으로 옮깁니다.'],
            appliedSummary: '목너비를 조금 줄였습니다.',
            reason: '변화를 작게 시험할 때 적합합니다.',
          },
        ],
        evidence,
      }
    : {
        conversationTitle: '카라 처짐 진단',
        heading: '카라 달림선 당김 및 처짐 진단',
        intro: '현재 목둘레가 카라 길이보다 길어 봉제선 당김이 발생하고 있습니다.',
        symptoms: [
          {
            id: 'neck-collar-tension',
            title: '카라 달림선 길이 불일치로 인한 울음',
            summary: '목둘레가 카라보다 길어 봉제 시 카라가 당겨지며 울 수 있습니다.',
            checkPoint: '목둘레와 카라 달림선의 실제 봉제 길이와 신축성을 확인하세요.',
            canModify: true,
          },
          {
            id: 'collar-stand-support',
            title: '카라 지지력 및 심지 강성 점검',
            summary: '원단 복원력이나 심지가 약하면 착용 중 카라가 처질 수 있습니다.',
            checkPoint: '카라 심지 두께와 원단 탄성 회복률을 확인하세요.',
            canModify: false,
          },
        ],
        evidence,
      };
};
