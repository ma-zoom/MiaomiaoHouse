import { Router } from "express";
const setupCodes=new Set(["pet_multi_schema_missing","pet_multi_migration_required","pet_schema_missing","pet_sharing_schema_missing"]);
export function pixelPetFailure(error,user){
  const status=error.status>=400&&error.status<=503?error.status:500,setup=setupCodes.has(error.code),admin=user?.role==="super_admin";
  const message=setup&&!admin?"宠物小屋正在升级，请联系 MAMA 完成初始化，处理后再来看看。":error.status?error.message:"宠物小屋暂时无法读取或保存，请稍后重试。";
  return {status,body:{message,code:error.status?error.code:"pet_unavailable",...(setup?{help:admin?"请按初始化说明完成处理，再重新加载小屋。":"请联系 MAMA 完成小屋升级，处理后点重新加载。"}:{})}};
}
function handle(operation) {
  return async(req,res)=>{
    try {res.json(await operation(req,req.auth.session.user));}
    catch(error){const failure=pixelPetFailure(error,req.auth.session.user);res.status(failure.status).json(failure.body);}
  };
}
const noStore=(_req,res,next)=>{res.set("Cache-Control","no-store");next();};
export function createPixelPetRouter({requireAuth,requireMenuAccess,service}) {
  const router=Router();router.use(noStore,requireAuth,requireMenuAccess("pixel-pet"));
  router.get("/",handle((req,user)=>service.read(user,req.query)));
  router.get("/pets",handle((req,user)=>service.listPets(user,req.query)));
  router.post("/eggs",handle((req,user)=>service.adopt(user,req.body)));
  router.post("/actions",handle((req,user)=>service.act(user,req.body)));
  router.patch("/name",handle((req,user)=>service.rename(user,req.body)));
  router.get("/events",handle((req,user)=>service.history(user,req.query)));
  return router;
}
export function createPixelPetSharingRouter({requireAuth,requireMama,service}) {
  const router=Router();router.use(noStore,requireAuth,requireMama);
  router.get("/",handle((_req,user)=>service.listSharing(user)));
  router.put("/:userId",handle((req,user)=>service.setSharing(user,Number(req.params.userId),req.body)));
  return router;
}