'use strict';
// Hidden window: captures the screen and streams it to the viewer over WebRTC.
// Input arrives on the data channel and is forwarded to the main process, which validates it.
let pc = null, dc = null, stream = null, sender = null, sid = null, chain = Promise.resolve();

// hint: 'detail' keeps text sharp (drops frames when the network is slow), 'motion' keeps 60 fps smooth
// (lowers sharpness instead), '' balances the two.
const PRESETS = {
  low: { maxWidth: 1280, fps: 15, bitrate: 1.5e6, hint: 'detail' },
  auto: { maxWidth: 1920, fps: 60, bitrate: 8e6, hint: '' },
  high: { maxWidth: 99999, fps: 60, bitrate: 15e6, hint: 'motion' },
};

async function applyQuality(name) {
  const p = PRESETS[name] || PRESETS.auto;
  if (!sender || !stream) return;
  const params = sender.getParameters();
  if (!params.encodings || !params.encodings.length) params.encodings = [{}];
  const track = stream.getVideoTracks()[0];
  track.contentHint = p.hint;
  const width = track.getSettings().width || 1920;
  params.encodings[0].scaleResolutionDownBy = Math.max(1, width / p.maxWidth);
  params.encodings[0].maxFramerate = p.fps;
  params.encodings[0].maxBitrate = p.bitrate;
  await sender.setParameters(params).catch((e) => console.warn('setParameters', e));
}

async function stop() {
  if (dc) { try { dc.close(); } catch (e) { /* ignore */ } }
  if (pc) { try { pc.close(); } catch (e) { /* ignore */ } }
  if (stream) stream.getTracks().forEach((t) => t.stop());
  pc = dc = stream = sender = null;
}

window.agent.onStop(() => stop());

window.agent.onStart(async (cfg) => {
  await stop();
  sid = cfg.sid;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: cfg.sourceId, maxFrameRate: 60 } },
    });
    // Windows: also send what the PC is playing (system "loopback" sound). Macs can't capture it without extra software.
    if (window.agent.platform === 'win32') {
      try {
        const a = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video: { mandatory: { chromeMediaSource: 'desktop', maxWidth: 2, maxHeight: 2, maxFrameRate: 1 } } });
        a.getVideoTracks().forEach((t) => t.stop());
        const at = a.getAudioTracks()[0];
        if (at) stream.addTrack(at);
      } catch (e) { console.warn('system sound unavailable', e); }
    }
    const track = stream.getVideoTracks()[0];
    const mine = (pc = new RTCPeerConnection({ iceServers: cfg.iceServers }));
    pc.onicecandidate = (e) => { if (e.candidate) window.agent.sendSignal(sid, { candidate: e.candidate }); };
    pc.onconnectionstatechange = () => { if (pc === mine) window.agent.peerState(mine.connectionState); };
    sender = pc.addTrack(track, stream);
    const sound = stream.getAudioTracks()[0];
    if (sound) pc.addTrack(sound, stream);
    dc = pc.createDataChannel('input');
    dc.onmessage = (e) => {
      let msg; try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (msg.t === 'quality') applyQuality(msg.p); else window.agent.sendInput(msg);
    };
    dc.onopen = () => dc.send(JSON.stringify({ t: 'info', width: track.getSettings().width, height: track.getSettings().height }));
    await pc.setLocalDescription(await pc.createOffer());
    await applyQuality('auto');
    window.agent.sendSignal(sid, { sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
  } catch (err) {
    console.error('capture failed', err);
    window.agent.peerState('failed');
  }
});

window.agent.onSignal((data) => {
  chain = chain.then(async () => {
    if (!pc || !data) return;
    if (data.sdp) await pc.setRemoteDescription(data.sdp);
    else if (data.candidate) await pc.addIceCandidate(data.candidate);
  }).catch((e) => console.warn('signal', e));
});
