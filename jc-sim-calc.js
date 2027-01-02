/* JC paper-simulation arithmetic: 170/171 verified calculator rules.
 * Pure functions; no wagering, no account or ledger access. All money integer fen.
 */
(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else root.JCSimCalc=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const limits={had:8,hhad:8,ttg:6,crs:4,hafu:4};
  const optionLimits={had:3,hhad:3,ttg:8,crs:31,hafu:9};
  function assert(ok,message){if(!ok)throw new Error(message);}
  const int=(n)=>Number.isSafeInteger(n);
  const cents=(value)=>Math.round(value*100);
  function officialRoundFen(value){
    assert(Number.isFinite(value)&&value>=0,"invalid bonus");
    // The official calculator uses toFixed(8), then judges the third decimal
    // digit and parity of the second digit; it does not inspect later digits.
    const [whole,frac=""]=Number(value).toFixed(8).split(".");
    let f=Number(whole)*100+Number(frac.slice(0,2));
    const third=Number(frac[2]||0);
    if(third>5||(third===5&&f%2===1))f++;
    assert(int(f),"amount overflow");
    return f;
  }
  function prizeCapFen(size){
    assert(int(size)&&size>=1&&size<=8,"invalid pass size");
    return (size===1?100000:size<=3?200000:size<=5?500000:1000000)*100;
  }
  function bonusFen(prices,multiple=1){
    assert(Array.isArray(prices)&&prices.length>=1&&prices.length<=8,"invalid count");
    assert(int(multiple)&&multiple>=1&&multiple<=50,"multiplier must be 1–50");
    assert(prices.every(x=>typeof x==="number"&&Number.isFinite(x)&&x>=1),"invalid price");
    let product=2;
    for(const sp of prices){product*=sp;if(product>=prizeCapFen(prices.length)/100)break;}
    const perNote=product>=prizeCapFen(prices.length)/100?prizeCapFen(prices.length):Math.max(200,officialRoundFen(product));
    return perNote*multiple; // Gross, not per-note tax.
  }
  function subsets(n,k){
    const out=[];
    function rec(start,arr){
      if(arr.length===k){out.push(arr);return;}
      for(let i=start;i<=n-(k-arr.length);i++)rec(i+1,arr.concat(i));
    }
    rec(0,[]);return out;
  }
  function validLeg(l){
    return l&&typeof l.key==="string"&&l.key&&Object.hasOwn(limits,l.market)&&Array.isArray(l.names)&&l.names.length&&l.names.length<=optionLimits[l.market]&&
      new Set(l.names).size===l.names.length&&l.names.every(x=>typeof x==="string"&&x.length)&&
      Array.isArray(l.prices)&&l.prices.length===l.names.length&&l.prices.every(x=>typeof x==="number"&&Number.isFinite(x)&&x>1)&&
      (l.market!=="hhad"||/^[+-]?\d+$/.test(String(l.line??"")));
  }
  function planCore(legs,multiple,passSizes,opts={}){
    const n=legs?.length;
    assert(int(n)&&n>=1&&n<=8,"需选择1–8场");
    assert(int(multiple)&&multiple>=1&&multiple<=50,"请输入1–50整数倍");
    assert(legs.every(validLeg),"选项或赔率不完整");
    assert(new Set(legs.map(l=>l.key)).size===n,"同场不能重复/混用异玩法");
    const cap=Math.min(...legs.map(l=>limits[l.market]));
    const sizes=passSizes==null?[n]:passSizes;
    assert(Array.isArray(sizes)&&sizes.length&&new Set(sizes).size===sizes.length&&
      sizes.every(k=>int(k)&&k>=1&&k<=n&&k<=cap),"所选关数不符合玩法资格");
    const selected=sizes.slice().sort((a,b)=>a-b);
    const groups=selected.flatMap(k=>subsets(n,k));
    if(selected.includes(1))assert(legs.every(l=>l.singleEligible===true),"单关须对应玩法实际开售");
    if(opts.checkSale&&selected.some(k=>k>1))assert(legs.every(l=>l.comboEligible===true),"组合玩法未确认开售");
    const count=groups.reduce((sum,g)=>sum+g.reduce((p,i)=>p*legs[i].names.length,1),0);
    const costFen=count*200*multiple;
    assert(int(count)&&int(costFen),"金额超出安全范围");
    const admissible=costFen<=600000;
    let maxFen=0,minAllHitFen=0,minOdds=Infinity,maxOdds=0;
    for(const group of groups){
      const lo=group.map(i=>Math.min(...legs[i].prices));
      const hi=group.map(i=>Math.max(...legs[i].prices));
      minOdds=Math.min(minOdds,lo.reduce((p,x)=>p*x,1));maxOdds=Math.max(maxOdds,hi.reduce((p,x)=>p*x,1));
      minAllHitFen+=bonusFen(lo,multiple);maxFen+=bonusFen(hi,multiple);
    }
    // Never allocate millions of rows. Above ticket limit is mathematical pressure test ONLY.
    const notes=[];
    if(admissible){
      for(const group of groups){
        const walk=(i,picks)=>{
          if(i===group.length){
            notes.push({passSize:group.length,picks,costFen:200*multiple,multiple,grossFen:bonusFen(picks.map(x=>x.sp),multiple)});
            return;
          }
          const index=group[i],l=legs[index];
          l.names.forEach((name,j)=>walk(i+1,picks.concat({index,key:l.key,market:l.market,line:l.line,option:name,optionIndex:j,sp:l.prices[j]})));
        };
        walk(0,[]);
      }
    }
    return {legs,multiple,passSizes:selected,count,costFen,admissible,notes,maxFen,minAllHitFen,minOdds,maxOdds,
      reason:admissible?null:"超单票6000元上限，仅数学压力测试，不可执行"};
  }
  function quote(legs,multiple,passSizes,opts={}){
    try{return {ok:true,...planCore(legs,multiple,passSizes,opts)};}
    catch(e){return {ok:false,reason:e.message};}
  }
  function settle(plan, resultByKey){
    if(!plan?.ok||!plan.admissible||!Array.isArray(plan.notes)||plan.notes.length!==plan.count)return {status:"invalid"};
    assert(resultByKey&&typeof resultByKey==="object","missing results");
    const rows=plan.notes.map(note=>{
      const results=note.picks.map(p=>resultByKey[p.key]);
      // Evidence must be explicit. A public score, cancellation indication or non-final result is insufficient.
      if(results.some(r=>!r||r.officialFinal!==true||!["final","void"].includes(r.status)))return {status:"pending",costFen:note.costFen};
      const active=note.picks.filter((p,i)=>results[i].status!=="void");
      if(!active.length){
        if(note.passSize===1)return {status:"refund",costFen:note.costFen,grossFen:0,refundFen:note.costFen};
        // All void requires an explicit official determination of this note.
        if(results.every(r=>r.allVoidRefundConfirmed===true))return {status:"refund",costFen:note.costFen,grossFen:0,refundFen:note.costFen};
        return {status:"pending",costFen:note.costFen};
      }
      const matched=note.picks.every((p,i)=>results[i].status==="void"||typeof results[i].winningOption==="string"&&results[i].winningOption===p.option);
      if(results.some(r=>r.status==="final"&&typeof r.winningOption!=="string"))return {status:"pending",costFen:note.costFen};
      return {status:matched?"hit":"miss",costFen:note.costFen,grossFen:matched?bonusFen(active.map(p=>p.sp),note.multiple):0,refundFen:0};
    });
    if(rows.some(r=>r.status==="pending"))return {status:"pending",rows,grossFen:null,refundFen:null,costFen:plan.costFen,netFen:null,roi:null};
    const grossFen=rows.reduce((n,r)=>n+r.grossFen,0),refundFen=rows.reduce((n,r)=>n+r.refundFen,0);
    const netBeforeTaxFen=grossFen+refundFen-plan.costFen;
    return {status:"final",rows,grossFen,refundFen,costFen:plan.costFen,netBeforeTaxFen,netFen:null,roi:null,
      note:"待核同人同期同游戏累计税费及锁价证据，不作为严格收益"};
  }
  function periodTotals(records, evidence){
    // records must include every final receipt in the *same person's same issue/game*;
    // never compute each winning basic note in isolation.
    if(!evidence||evidence.complete!==true||evidence.verified!==true||evidence.realLock!==true||!evidence.period||!evidence.game||!evidence.samePerson||
      !Array.isArray(records)||!records.length||new Set(records.map(r=>r.key)).size!==records.length||
      !records.every(r=>r.status==="final"&&r.period===evidence.period&&r.game===evidence.game&&r.person===evidence.samePerson&&r.key&&["grossFen","refundFen","costFen"].every(k=>int(r[k])&&r[k]>=0))||
      !int(evidence.feesFen)||evidence.feesFen<0)return {taxFen:null,netFen:null,roi:null,status:"N/A"};
    const sum=k=>records.reduce((n,r)=>n+r[k],0);
    const grossFen=sum("grossFen"),refundFen=sum("refundFen"),costFen=sum("costFen");
    const taxFen=grossFen>1000000?officialRoundFen(grossFen/100*0.2):0;
    const netFen=grossFen+refundFen-costFen-taxFen-evidence.feesFen;
    return {status:"verified",taxFen,netFen,roi:costFen?100*netFen/costFen:null};
  }
  function scenarioPair(group){
    const f=group.fixtures||[],bets=Number(group.basic_bets);
    if(f.length!==2||!int(bets)||![1,2,3,4].includes(bets))return null;
    const [a,b]=f,widths=f.map(x=>Number(x.width));
    if(widths.some(x=>x!==1&&x!==2)|| (widths[0]*widths[1]!==bets&&!(bets===3&&widths[0]*widths[1]===2)))return null;
    const expectedCost=Number(group.virtual_stake_yuan??bets*100);
    const multiple=expectedCost/(2*bets);
    if(!int(multiple)||multiple<1||multiple>50)return null;
    const price=(x,k)=>{let v=Number(x.prices?.[k]);return v>1&&Number.isFinite(v)?v:null;};
    const opts=f.map(x=>x.width===2||Number(x.width)===2?[x.direction,x.second]:[x.direction]);
    const branches=[];
    for(const x of opts[0])for(const y of opts[1]){
      const sp=[price(a,x),price(b,y)];
      if(sp.some(v=>v==null)||!x||!y)return null;
      branches.push(bonusFen(sp,multiple)/100);
    }
    if(bets===1)return {favorite:branches[0],second:null,miss:0,twoFavorite:null,twoSecond:null};
    if(bets===4)return {favorite:Math.max(...branches),second:null,miss:0,twoFavorite:null,twoSecond:null,four:branches};
    if(bets===3)return {favorite:2*branches[0],second:branches[1],miss:0,twoFavorite:branches[0],twoSecond:branches[1]};
    return {favorite:branches[0],second:branches[1],miss:0,twoFavorite:branches[0],twoSecond:branches[1]};
  }
  return {officialRoundFen,prizeCapFen,bonusFen,quote,settle,periodTotals,scenarioPair};
});
