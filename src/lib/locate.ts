/** 현재 위치를 한 번 읽는다. 실패하면 사용자가 할 수 있는 일을 적은 오류를 던진다. */
export function locate(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('이 브라우저에서는 현재 위치를 쓸 수 없어요. 지역 이름으로 검색해 주세요.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      () => reject(new Error('현재 위치를 가져오지 못했어요. 브라우저 설정에서 이 사이트의 위치 권한을 허용한 뒤 다시 눌러 주세요.')),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}
