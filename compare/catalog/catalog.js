(() => {
  'use strict';
  const dict={
    en:{play:'Compare videos',photo:'Photo',edit:'Try this effect ↗',official:'Open original studio ↗',still:'Same photograph',reference:'Visitor preview',output:'Rendered frame',loading:'Loading comparison…',fail:'Could not open this comparison.',stillNote:'Both sides use the same harbor photograph. Mosh-Pro was captured in its visitor preview with its watermark. Transparent areas are shown on black.',videoNote:'Both sides use the same 4-second clip. The left time is the original studio playhead observed at capture. Screen updates can differ from this clock. The right time is the decoded Tonepress frame.'},
    zh:{play:'三项动态对照',photo:'照片',edit:'用这个效果试作 ↗',official:'打开原版工作台 ↗',still:'同一张照片',reference:'原版预览',output:'成片取帧',loading:'正在读取对照图…',fail:'这张对照图未能加载。',stillNote:'两边使用同一张海港照片。左侧保留 Mosh-Pro 访客预览的水印，透明区域统一显示在黑底上。',videoNote:'两边使用同一段 4 秒测试片。左侧标注采集时原版界面的播放头读数，画面可能晚于读数更新。右侧标注 Tonepress 的解码帧时间。'},
    ja:{play:'動画の比較',photo:'写真',edit:'この効果を試す ↗',official:'元のスタジオを開く ↗',still:'同じ写真',reference:'プレビュー',output:'処理フレーム',loading:'比較画像を読み込み中…',fail:'比較画像を読み込めません。',stillNote:'どちらも同じ港の写真です。左は透かし付きの Mosh-Pro ゲストプレビューです。透明部分は黒で表示しています。',videoNote:'両側で同じ4秒の動画を使用。左は撮影時の再生ヘッドの値で、表示フレームの更新にはずれがあります。右は Tonepress がデコードしたフレームです。'},
    ko:{play:'동영상 비교',photo:'사진',edit:'이 효과 사용 ↗',official:'원본 스튜디오 열기 ↗',still:'같은 사진',reference:'방문자 미리보기',output:'처리된 프레임',loading:'비교 이미지 불러오는 중…',fail:'비교 이미지를 열 수 없습니다.',stillNote:'양쪽 모두 같은 항구 사진을 사용합니다. 왼쪽은 워터마크가 있는 Mosh-Pro 방문자 미리보기입니다. 투명한 부분은 검게 표시됩니다.',videoNote:'양쪽 모두 같은 4초 영상을 사용합니다. 왼쪽은 캡처 시 원본 재생 헤드의 시간으로 화면 갱신과 차이가 있을 수 있습니다. 오른쪽은 Tonepress에서 디코딩한 프레임의 시간입니다.'}
  };
  const $=id=>document.getElementById(id),rows=window.catalogRows,query=new URLSearchParams(location.search);
  const controls={
    en:{enlarge:'Enlarge',close:'Close',language:'Language',prev:'Previous effect',next:'Next effect',effect:'Effect',modes:'Still or time in the clip',nav:'Related pages',title:'Effects atlas'},
    zh:{enlarge:'放大对照',close:'关闭',language:'语言',prev:'上一个效果',next:'下一个效果',effect:'效果',modes:'照片或视频时刻',nav:'相关页面',title:'效果图册'},
    ja:{enlarge:'比較画像を拡大',close:'閉じる',language:'言語',prev:'前のエフェクト',next:'次のエフェクト',effect:'エフェクト',modes:'写真または動画の時刻',nav:'関連ページ',title:'エフェクト図鑑'},
    ko:{enlarge:'비교 이미지 확대',close:'닫기',language:'언어',prev:'이전 효과',next:'다음 효과',effect:'효과',modes:'사진 또는 동영상 시점',nav:'관련 페이지',title:'효과 모음'}
  };
  const groups={
    'Time-Based':['时间与帧','時間とフレーム','시간과 프레임'],'Glitch':['故障','グリッチ','글리치'],
    'Reframing':['重构画幅','リフレーム','프레이밍'],'Displacement':['位移','ディスプレイスメント','변위'],
    'Repetition':['重复','リピート','반복'],'Tone & Contrast':['色调与对比','トーンとコントラスト','톤과 대비'],
    'Dots & Pixels':['点阵与像素','ドットとピクセル','도트와 픽셀'],'Color':['色彩','カラー','색상'],
    'Optics':['镜头','光学','광학'],'Screen & Film':['屏幕与胶片','画面とフィルム','화면과 필름'],
    'Content':['内容','コンテンツ','콘텐츠'],'Generators':['生成','ジェネレーター','생성'],'Masking':['遮罩','マスキング','마스킹']
  };
  const languageIndex={zh:0,ja:1,ko:2};
  const dialog=$('zoomDialog'), enlarge=$('enlarge'), frameRail=$('frameRail');
  const supportsDialog=typeof dialog.showModal==='function';
  enlarge.hidden=!supportsDialog;
  const storageKey='tonepress-language';
  let lang='en',ticket=0,asset=-1,current,frame=Math.max(0,Math.min(3,Math.trunc(Number(query.get('frame')))||0));
  let dataMoshFrames;
  let index=Math.max(0,rows.findIndex(row=>row.id===query.get('effect')));
  try{const saved=localStorage.getItem(storageKey);if(Object.hasOwn(dict,saved))lang=saved;}catch{}
  rows.forEach(row=>{const option=new Option(row.name,row.id);$('effect').add(option);});
  function loadDataMoshFrames() {
    if(!dataMoshFrames) {
      const image=new Image();
      image.src='data-mosh-v14.png';
      dataMoshFrames=image.decode().then(()=>image).catch(error=>{dataMoshFrames=null;throw error;});
    }
    return dataMoshFrames;
  }
  async function render() {
    const serial=++ticket,r=rows[index],label=dict[lang];
    const ui=controls[lang];
    const updated=r.id==='mosh-data-mosh'&&frame>0;
    const version=updated?'v14':'v11';
    document.documentElement.lang=lang==='zh'?'zh-CN':lang;
    $('language').value=lang;$('name').textContent=r.name;$('effect').value=r.id;
    document.title=`${r.name} · ${ui.title} · Tonepress`;
    $('group').textContent=(index+1)+' / '+rows.length+' · '+(groups[r.group]?.[languageIndex[lang]]||r.group);
    for(const el of document.querySelectorAll('[data-t]'))el.textContent=label[el.dataset.t]??ui[el.dataset.t];
    for(const id of ['language','prev','next','effect']) $(id).setAttribute('aria-label',ui[id]);
    frameRail.setAttribute('aria-label',ui.modes);
    document.querySelector('.page-nav nav').setAttribute('aria-label',ui.nav);
    for(const el of document.querySelectorAll('[data-frame]'))el.setAttribute('aria-pressed',String(Number(el.dataset.frame)===frame));
    window.TonepressSurfaces?.updateRail(frameRail);
    enlarge.disabled=true;
    $('edit').href='../../?mosh&effect='+encodeURIComponent(r.id)+(frame?'&sample=motion':'');
    $('origTime').textContent=frame?label.reference+' · '+r.clock[frame-1].toFixed(3)+' s':label.still;
    $('localTime').textContent=frame?label.output+' · '+frame.toFixed(3)+' s':label.still;
    const notes={
      ...(updated?{'mosh-data-mosh':{en:'These stills are from the v14 export. The motion comparison can zoom in on the same area around the pillar on both sides.',zh:'这三张视频帧来自 v14 成片。打开动态对照，可同时放大两侧柱边的同一区域。',ja:'この3枚は v14 の書き出し動画のコマです。動画比較では柱の周りの同じ範囲を左右で拡大できます。',ko:'이 세 장은 v14 내보내기 영상의 프레임입니다. 동영상 비교에서는 양쪽에서 기둥 주변의 같은 영역을 확대할 수 있습니다.'}}:{}),
      'mosh-feedback':{en:'Watch the fading copies behind the target. The default now keeps the source colors, zoom and rotation neutral.',zh:'留意红色标记身后的几层淡影。新版的默认缩放与旋转保持中性，拖影保留原色。',ja:'マーカーの後ろに重なる薄い残像を確認できます。初期状態では色、倍率、回転を変えません。',ko:'표식 뒤로 겹쳐지는 옅은 잔상을 보세요. 기본 설정에서 원색과 크기, 회전이 유지됩니다.'},
      'mosh-slit-scan':{en:'Follow the target through eight vertical slices. The newest slice is on the left, with earlier frames towards the right.',zh:'跟着标记穿过八条竖向切片。左边取最新画面，越往右取到的帧越早。',ja:'8本の縦帯を通るマーカーを追ってください。左側が新しく、右に行くほど古いフレームです。',ko:'표식이 여덟 개의 세로 띠를 지나는 모습을 보세요. 왼쪽이 가장 최근 프레임이고 오른쪽으로 갈수록 이전 프레임입니다.'},
      'mosh-super8':{en:'The reference was captured after the film assets loaded. Look at the film gate, dust and light leaks at the edges.',zh:'这里取的是原版胶片素材加载完成后的画面。可以重点比较片门、灰尘以及画面边缘的漏光。',ja:'フィルム素材の読み込み後に記録しました。フィルムゲート、ほこり、端の光漏れを比較できます。',ko:'원본 필름 소재가 로드된 뒤 캡처했습니다. 필름 게이트와 먼지, 가장자리의 빛샘을 비교하세요.'},
      'mosh-strobe':{en:'Dark-frame brightness was calibrated. The original can be in a different phase at the same playhead time.',zh:'暗帧亮度已校准。在相同的播放头读数上，原版有时会处于不同的明暗阶段。',ja:'暗いコマの明るさを調整しました。同じ再生時刻でも元の点滅位相は異なることがあります。',ko:'어두운 프레임의 밝기를 맞췄습니다. 같은 재생 위치에서도 원본의 점멸 위상은 다를 수 있습니다.'}
    };
    $('note').textContent=(notes[r.id]?.[lang] ? notes[r.id][lang]+' ' : '')+(frame?label.videoNote:label.stillNote);
    const motionIds=['mosh-data-mosh','mosh-feedback','mosh-slit-scan'];
    document.querySelector('a[data-t="play"]').href=r.id==='mosh-data-mosh'?
      '../?loop=exit#'+r.id:motionIds.includes(r.id)?'../#'+r.id:'../';
    const url=new URL(location.href);url.searchParams.set('effect',r.id);url.searchParams.set('frame',frame);history.replaceState(null,'',url);
    $('status').textContent=label.loading;
    try{
      const sheet=Math.floor(index/6);
      const prior=asset===sheet&&current?Promise.resolve(current):(()=>{
        const img=new Image();img.src='pairs-'+String(sheet).padStart(2,'0')+'.webp';return img.decode().then(()=>img);
      })();
      const [atlas,newFrames]=await Promise.all([prior,updated?loadDataMoshFrames():null]);
      if(serial!==ticket)return;
      current=atlas;asset=sheet;
      const y=((index%6)*4+frame)*256;
      $('left').getContext('2d').drawImage(atlas,0,y,384,256,0,0,384,256);
      $('right').getContext('2d').drawImage(newFrames||atlas,newFrames?0:384,newFrames?(frame-1)*256:y,384,256,0,0,384,256);
      $('localTime').previousElementSibling.textContent='Tonepress '+version;
      $('left').setAttribute('aria-label',r.name+' · Mosh-Pro');
      $('right').setAttribute('aria-label',r.name+' · Tonepress '+version);
      enlarge.disabled=false;
      if(dialog.open) copyComparison();
      $('status').textContent='';
    }catch{
      if(serial!==ticket)return;
      for(const side of ['left','right']) $(side).getContext('2d').clearRect(0,0,384,256);
      $('status').textContent=label.fail;
    }
  }
  function copyComparison() {
    $('zoomTitle').textContent=$('name').textContent;
    for(const [src,id,caption] of [['left','zoomLeft','zoomLeftLabel'],['right','zoomRight','zoomRightLabel']]) {
      const source=$(src), canvas=$(id);
      canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
      canvas.getContext('2d').drawImage(source,0,0);
      canvas.setAttribute('aria-label',source.getAttribute('aria-label'));
      $(caption).textContent=source.previousElementSibling.innerText.trim();
    }
  }
  function move(delta) {index=(index+delta+rows.length)%rows.length;render();}
  enlarge.addEventListener('click',()=>{
    if(!supportsDialog||enlarge.disabled) return;
    copyComparison();
    dialog.showModal();
  });
  dialog.addEventListener('click',event=>{
    const rect=dialog.getBoundingClientRect();
    if(event.target===dialog&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)) dialog.close();
  });
  dialog.addEventListener('close',()=>{if(!enlarge.disabled) enlarge.focus({preventScroll:true});});
  addEventListener('keydown',event=>{
    if(dialog.open||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.defaultPrevented||
      event.target.closest?.('select,input,textarea,[contenteditable]')) return;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight') {event.preventDefault();move(event.key==='ArrowLeft'?-1:1);}
  });
  $('effect').onchange=e=>{index=rows.findIndex(r=>r.id===e.target.value);render();};
  $('prev').onclick=()=>move(-1);
  $('next').onclick=()=>move(1);
  $('language').onchange=e=>{lang=e.target.value;try{localStorage.setItem(storageKey,lang);}catch{}render();};
  addEventListener('storage',event=>{
    if(event.key!==storageKey) return;
    lang=Object.hasOwn(dict,event.newValue)?event.newValue:'en';
    render();
  });
  for(const b of document.querySelectorAll('[data-frame]'))b.onclick=()=>{frame=Number(b.dataset.frame);render();};
  render();
  window.TonepressSurfaces?.mountRail(frameRail,'button[aria-pressed="true"]');
})();
