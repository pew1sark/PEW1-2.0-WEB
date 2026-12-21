import test from 'node:test';
import assert from 'node:assert/strict';
import {cotizar,programar} from './dropi.mjs';
const cat = new Map(['a','b'].map(s=>[s,{precio:9990,costoMaximo:4000}]));
const api = {inventario:async sku=>({sku,bodega:sku,stock:2,costo:4000}),
 flete:async()=>({referencia:'test',valor:3000,vence:2000})};
const a={sku:'a',cantidad:1}, b={...a,sku:'b'};
const quote=(items,p=api)=>cotizar(items,{comuna:'Tomé'},cat,p,1000);
test('agrupa duplicados y calcula por bodega',async()=>assert.equal((await quote([a,a,b])).total,35970));
test('rechaza sobreventa acumulada',()=>assert.rejects(quote([a,a,a]),/SIN_STOCK/));
test('rechaza flete sin confirmar',()=>assert.rejects(quote([a],{...api,flete:async()=>null}),/SIN_FLETE/));
test('precio del navegador ignorado',async()=>assert.equal((await quote([{...a,precio:1}])).total,12990));
const pedido={...await quote([a,b]),numero:'prueba',estado:'pagado',pagoId:'1',reservaConfirmada:true};
const pago={id:1,status:'approved',external_reference:'prueba',currency_id:'CLP',transaction_amount:25980,transaction_amount_refunded:0};
for(const patch of [{currency_id:'USD'},{transaction_amount:1},{status:'pending'},{transaction_amount_refunded:100},{external_reference:'otro'}]){
 test('bloquea '+JSON.stringify(patch),()=>assert.rejects(programar(pedido,{...pago,...patch},null,1500),/REVISAR_PAGO/));
}
test('reserva vencida',()=>assert.rejects(programar(pedido,pago,null,2100),/REVALIDAR_RESERVA/));
test('cola simulada, dos avisos, dos paquetes prepagados',async()=>{
 const jobs=new Map(), cola={insertarUnaVez:rows=>rows.forEach(r=>jobs.set(r.clave,r))};
 await Promise.all([1,2].map(()=>programar(pedido,pago,cola,1500)));
 assert.equal(jobs.size,2);assert([...jobs.values()].every(x=>x.contraEntrega===false));
});
