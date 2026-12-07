import { frameAssets } from './icon-frames.js';

// Session catalog of profile effects, mirroring IconFrameCatalog: one
// fetch per account, rows keyed by the inventory id that user profiles
// carry in their profileEffect field. Assets reuse frameAssets from
// icon-frames.js (metadata.assets with type "base" / "mainAnimation").
export class ProfileEffectCatalog {
  constructor(){this.reset();}
  reset(account=''){this.account=account;this.epoch=(this.epoch||0)+1;this.rows=new Map();this.ready=false;this.failed=false;this.inflight=null;}
  async load(api,account){
    if(account!==this.account)this.reset(account);
    if(!account||this.ready||this.failed)return;
    if(this.inflight)return this.inflight;
    const epoch=this.epoch;
    const task=(async()=>{try{
      const rows=await api.fetchJson('/cosmetics/index/profileEffect');
      if(epoch!==this.epoch)return;
      if(!Array.isArray(rows))throw Error('Invalid profile effect index');
      this.rows=new Map(rows.filter(r=>typeof r?.id==='string').map(r=>[r.id,frameAssets(r)]));this.ready=true;
    }catch(error){if(epoch===this.epoch)this.failed=true;throw error;}finally{if(epoch===this.epoch)this.inflight=null;}})();
    this.inflight=task;return task;
  }
  assets(id){return this.rows.get(id)||null;}
}
