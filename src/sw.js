// 앱은 온라인 전용이다(오프라인 저장 기능을 뺐다). 이 파일은 예전 버전이 폰·브라우저에 설치한 서비스 워커를 대신해
// 남은 캐시를 모두 지우고 스스로 해제한다. 화면을 강제로 새로고침하지는 않는다(풀던 답이 사라지지 않게). 다음에 열 때 서버의 최신 파일을 받는다.
// 예전 서비스 워커가 남아 있는 기기를 위해 이 파일은 지우지 않는다. 새 코드는 서비스 워커를 등록하지 않는다.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.clients.claim();
      await self.registration.unregister();
    })(),
  );
});
