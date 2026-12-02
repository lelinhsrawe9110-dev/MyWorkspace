export class ContinuousVoice {
  constructor({createSession,read,write,isValid,onState,onError,language='zh-CN',restartDelay=400}) {
    Object.assign(this,{createSession,read,write,isValid,onState,onError,language,restartDelay});
    this.running = false;
    this.session = null;
    this.timer = null;
  }
  start() {
    this.running = true;
    this.onState(true);
    this.listen();
  }
  listen() {
    if (!this.running || !this.isValid()) { this.abort(); return; }
    const session = this.createSession();
    this.session = session;
    const original = this.read();
    const prefix = original + (original && !/\s$/.test(original) ? '\n' : '');
    session.lang = this.language;
    session.continuous = true;
    session.interimResults = true;
    session.onresult = event => {
      if (this.session !== session || !this.isValid()) return;
      const transcript = Array.from(event.results).map(result=>result[0]?.transcript || '').join('');
      if (transcript) this.write((prefix + transcript).slice(0,12000));
      if (this.read().length >= 12000) this.stop();
    };
    session.onerror = event => {
      if (this.session !== session) return;
      if (event.error === 'no-speech') return;
      this.abort();
      if (event.error !== 'aborted') this.onError(event.error);
    };
    session.onend = () => {
      if (this.session !== session) return;
      clearTimeout(this.timer);
      this.timer = null;
      this.session = null;
      if (this.running && this.isValid()) {
        this.timer = setTimeout(()=>{ this.timer = null; this.listen(); },this.restartDelay);
      } else this.finish();
    };
    try { session.start(); }
    catch { this.abort(); this.onError('start-failed'); }
  }
  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.session) { this.finish(); return; }
    try {
      this.session.stop();
      if (this.session) this.timer = setTimeout(()=>this.abort(),1500);
    }
    catch { this.abort(); }
  }
  abort() {
    this.running = false;
    clearTimeout(this.timer);
    this.timer = null;
    const session = this.session;
    this.session = null;
    try { session?.abort(); } catch {}
    this.finish();
  }
  finish() {
    this.running = false;
    this.onState(false);
  }
}
