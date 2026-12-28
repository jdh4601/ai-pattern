import styles from './App.module.css';

export function App() {
  return (
    <main className={styles.empty}>
      <h1>패턴을 열어 주세요</h1>
      <p>ASTM 또는 AAMA 형식의 DXF 파일을 사용할 수 있습니다.</p>
      <button type="button">DXF 열기</button>
    </main>
  );
}
