import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Header from '../Components/Header';
import Footer from '../Components/Footer';
import CardBody from '../Components/CardBody';
import request from '../Config/api';
import styles from '../Styles/Category.module.scss';

export default function Category() {
 const location = useLocation();
 const initialType = () => ({'giay-nam':'1','giay-nu':'2','giay-tre-em':'3'}[location.pathname.split('/')[2]] || '');
 const [products,setProducts]=useState([]), [type,setType]=useState(initialType), [brand,setBrand]=useState(''), [query,setQuery]=useState(''), [price,setPrice]=useState(''), [sort,setSort]=useState('name'), [page,setPage]=useState(1), [loading,setLoading]=useState(true), [error,setError]=useState(''), [retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError('');request.get('/api/products').then(r=>{if(active)setProducts(r.data);}).catch(()=>{if(active)setError('Không tải được sản phẩm. Kiểm tra kết nối rồi thử lại.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[retry]);
 useEffect(()=>{const params=new URLSearchParams(location.search);setType(initialType());setBrand(params.get('brand')||'');setQuery(params.get('q')||'');setPage(1);},[location.pathname,location.search]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>setPage(1),[type,brand,query,price,sort]);
 const brands=[...new Set(products.map(p=>p.brand).filter(Boolean))].sort();
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const filtered=products.filter(p=>(!type||Number(p.type)===Number(type)||([1,2].includes(Number(type))&&Number(p.type)===4))&&(!brand||p.brand===brand)&&normalize(p.name+' '+(p.brand||'')).includes(normalize(query))&&(!price||(price==='low'?p.price<1000000:price==='mid'?p.price>=1000000&&p.price<=2500000:p.price>2500000))).sort((a,b)=>sort==='asc'?a.price-b.price:sort==='desc'?b.price-a.price:a.name.localeCompare(b.name,'vi'));
 const count=Math.max(1,Math.ceil(filtered.length/12)), current=Math.min(page,count);
 const reset=()=>{setBrand('');setQuery('');setPrice('');setType(initialType());setSort('name');setPage(1);};
 return <><Header/><main className={styles.main}>
 <section className={styles.hero}><p>URBAN SOLE / THE SNEAKER EDIT</p><h1>THE SNEAKER<br/><em>COLLECTION.</em></h1><p>Những thiết kế biểu tượng. Những lựa chọn mang chất riêng.</p><a href="#catalog">Tìm mẫu giày của bạn ↓</a></section>
 <section id="catalog" className={styles.catalog}><div className={styles.heading}><h2>Bộ sưu tập</h2><span aria-live="polite">{loading?'Đang tải…':`${filtered.length} sản phẩm`}</span></div>
 <div className={styles.brands} aria-label="Lọc thương hiệu"><button aria-pressed={!brand} onClick={()=>setBrand('')}>Tất cả thương hiệu</button>{brands.map(b=><button key={b} aria-pressed={brand===b} onClick={()=>setBrand(b)}>{b}</button>)}</div>
 <div className={styles.filters}>
 <label>Tìm sản phẩm<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Tên giày hoặc thương hiệu"/></label>
 <label>Dành cho<select value={type} onChange={e=>setType(e.target.value)}><option value="">Tất cả</option><option value="1">Nam</option><option value="2">Nữ</option><option value="3">Trẻ em</option><option value="4">Unisex</option></select></label>
 <label>Khoảng giá<select value={price} onChange={e=>setPrice(e.target.value)}><option value="">Tất cả mức giá</option><option value="low">Dưới 1 triệu</option><option value="mid">1 – 2,5 triệu</option><option value="high">Trên 2,5 triệu</option></select></label>
 <label>Sắp xếp<select value={sort} onChange={e=>setSort(e.target.value)}><option value="name">Tên A – Z</option><option value="asc">Giá tăng dần</option><option value="desc">Giá giảm dần</option></select></label><button onClick={reset}>Đặt lại bộ lọc</button></div>
 {loading?<p role="status">Đang tải bộ sưu tập…</p>:error?<div role="alert">{error}<button onClick={()=>setRetry(x=>x+1)}>Thử lại</button></div>:filtered.length?<div className={styles.grid}>{filtered.slice((current-1)*12,current*12).map(p=><CardBody key={p._id} item={p}/>)}</div>:<div className={styles.empty}><h3>Chưa tìm thấy đôi giày phù hợp</h3><p>Thử đổi thương hiệu hoặc mở rộng khoảng giá.</p><button onClick={reset}>Xóa bộ lọc</button></div>}
 {!loading&&!error&&filtered.length>12&&<nav className={styles.pagination} aria-label="Phân trang"><button disabled={current===1} onClick={()=>setPage(current-1)}>Trước</button><span>Trang {current} / {count}</span><button disabled={current===count} onClick={()=>setPage(current+1)}>Sau</button></nav>}
 </section></main><Footer/></>;
}
