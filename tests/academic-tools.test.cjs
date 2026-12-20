const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../academic-tools.js'),'utf8'),ctx);
test('minimum final respects eligibility, the independent final threshold, rounding and mark increments',()=>{
    assert.equal(ctx.minimumFinalMark(12.49,50,50),null);
    assert.equal(ctx.minimumFinalMark(12.5,50,50),36.51);
    assert.equal(ctx.minimumFinalMark(12.5,50,50,.5),37);
    assert.equal(ctx.minimumFinalMark(40,50,50),12.5);
    assert.equal(ctx.minimumFinalMark(10,40,60),39.01);
    assert.equal(ctx.minimumFinalMark(10,40,60,1),40);
    assert.equal(ctx.minimumFinalMark(25,50,60),null);
    for(const [cw,cwm,fm] of [[12.5,50,50],[40,50,50],[10,40,60],[30.25,40,60]]) {
        for(const step of [.01,.1,.5,1]) {
            const score=ctx.minimumFinalMark(cw,cwm,fm,step);
            assert.ok(score>=fm/4 && Math.ceil(Number((cw+score).toFixed(8)))>=50);
            const previous=Number((score-step).toFixed(8));
            assert.ok(previous<fm/4 || Math.ceil(Number((cw+previous).toFixed(8)))<50);
        }
    }
});
const base={gpa:1.8,hours:60,term:'regular',mode:'regular',warning:'yes',elapsed:1,priorLow:'no'};
test('academic standing distinguishes first/summer semesters and expired warning periods',()=>{
    assert.match(ctx.academicStanding({...base,gpa:.9,term:'first'}),/مستثنى/);
    assert.match(ctx.academicStanding({...base,gpa:.9,term:'summer'}),/الصيفي مستثنى/);
    assert.match(ctx.academicStanding({...base,gpa:.9,priorLow:'yes'}),/الفصل من الجامعة/);
    assert.match(ctx.academicStanding({...base,elapsed:2}),/خطر فصل/);
    assert.match(ctx.academicStanding({...base,warning:'unknown'}),/لا يمكن تقدير/);
    assert.match(ctx.academicStanding({...base,hours:99}),/استثناء/);
    assert.match(ctx.academicStanding({...base,hours:NaN}),/أدخل/);
    assert.match(ctx.academicStanding({...base,gpa:2}),/لا يثبت ذلك وحده/);
});
test('remedial guidance uses admission GPA and elapsed terms without automatic admission',()=>{
    assert.match(ctx.academicStanding({...base,mode:'remedial'}),/حدّد معدل بداية/);
    assert.match(ctx.academicStanding({...base,mode:'remedial',remedialStart:'low',gpa:1.4}),/لم يتحقق هدف/);
    assert.match(ctx.academicStanding({...base,mode:'remedial',remedialStart:'high',elapsed:4}),/انقضت مهلة/);
    assert.match(ctx.academicStanding({...base,mode:'remedial',remedialStart:'high',elapsed:4,hours:99}),/فصلين إضافيين/);
});
