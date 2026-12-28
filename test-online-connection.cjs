const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync(require('node:path').join(__dirname,'online.js'),'utf8');
const code=src.slice(src.indexOf('let onlineStarting='),src.indexOf('el("online-copy")'));
test('simultaneous create/join calls only start one Firebase operation; controls restored on completion/error',async()=>{
 const nodes={'online-create':{disabled:false},'online-join':{disabled:false}};let calls=[],finish;
 const ctx=vm.createContext({el:id=>nodes[id],init:kind=>{calls.push(kind);return new Promise((resolve,reject)=>{finish={resolve,reject}})}});
 vm.runInContext(code,ctx);
 const a=nodes['online-create'].onclick();await nodes['online-join'].onclick();assert.deepEqual(calls,['create']);assert.equal(nodes['online-create'].disabled,true);finish.resolve();await a;assert.equal(nodes['online-join'].disabled,false);
 const b=nodes['online-join'].onclick();finish.reject(Error('network'));await assert.rejects(b);assert.equal(nodes['online-create'].disabled,false);
});
