const path=require('path');
require('dotenv').config({path:path.join(__dirname,'../.env')});
const mongoose=require('mongoose');const fs=require('fs');
const Product=require('../src/models/ModelProducts');
(async()=>{try{
 await mongoose.connect(process.env.CONNECT_DB,{serverSelectionTimeoutMS:7000});
 const rows=require('../data/urban-catalog.json');
 const backup=path.join(__dirname,'../data/products-before-'+Date.now()+'.json');
 fs.writeFileSync(backup,JSON.stringify(await Product.find({}).lean(),null,2));
 const ops=rows.map(row=>{const {_id,imageSource,...data}=row;return {updateOne:{filter:{_id:new mongoose.Types.ObjectId(_id.$oid)},update:{$set:{...data,searchNormalizationVersion:0}},upsert:true}}});
 const result=await Product.bulkWrite(ops);console.log(JSON.stringify({matched:result.matchedCount,inserted:result.upsertedCount,modified:result.modifiedCount,backup}));
 }catch(e){console.error(e.message);process.exitCode=1;}finally{await mongoose.disconnect();}})();
