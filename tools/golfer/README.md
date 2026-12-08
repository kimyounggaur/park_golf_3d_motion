# 골퍼 인물 모델 (MakeHuman)

코치와 동반자의 몸·얼굴·피부·머리·눈·옷·신발은 [MakeHuman](http://www.makehumancommunity.org)의 CC0(퍼블릭 도메인) 자료로 만들었습니다. 뼈대와 동작(스윙·어프로치·퍼팅)은 원래 GLB의 것을 그대로 쓰고, 새 몸을 그 뼈대의 관절 위치에 맞춰 입혔습니다. 손은 그립 모양으로 만든 원래 장갑을 그대로 씁니다.

## 다시 만들기

1. MakeHuman 자료: `npm pack ara3d-data@1.3.0` 후 압축을 풀어 `package/assets`를 씁니다(MakeHuman CC0 자료를 묶은 패키지, `assets/LICENSE.txt` 참고).
2. 원본 GLB: 교체 전 커밋 `83bbca1`의 `dist/assets/GLB`를 꺼냅니다.
   `git archive 83bbca1 dist/assets/GLB | tar -x -C /tmp/orig`
3. `python3 -I tools/golfer/make_all.py <assets> /tmp/orig/dist/assets/GLB <출력 폴더>` (numpy, Pillow 필요)
4. 출력 폴더의 `Motion/`, `Characters/`, `Scene/` GLB를 `dist/assets/GLB/`에 복사합니다.

나이·체형·옷 색·머리 모양은 `make_all.py`의 `COACH`, `PARTNER` 값으로 바꿉니다.
