import {useState} from 'react';
import {Link,NavLink,useNavigate} from 'react-router-dom';
import Offcanvas from 'react-bootstrap/Offcanvas';
import {useStore} from '../hooks/useStore';
import {requestLogout} from '../Config/api';
import styles from '../Styles/Header.module.scss';
export default function Header(){
 const [open,setOpen]=useState(false),[q,setQ]=useState('');const {dataUser,dataCart}=useStore();const nav=useNavigate();
 const count=(dataCart||[]).reduce((n,c)=>n+(c.products||[]).reduce((s,p)=>s+Number(p.quantity||0),0),0);
 const links=[['/category','Bộ sưu tập'],['/category/giay-nam','Nam'],['/category/giay-nu','Nữ'],['/category/giay-tre-em','Trẻ em']];
 const search=e=>{e.preventDefault();setOpen(false);nav('/category?q='+encodeURIComponent(q.trim()));};
 const logout=async()=>{await requestLogout();window.location.href='/';};
 return <header className={styles.header}><div className={styles.announcement}>URBAN SOLE — FIND YOUR OWN PACE.</div><div className={styles.bar}>
 <Link to="/" className={styles.logo} aria-label="Urban Sole — Trang chủ">URBAN SOLE<span>®</span></Link>
 <nav className={styles.nav} aria-label="Điều hướng chính">{links.map(([to,label])=><NavLink end key={to} to={to}>{label}</NavLink>)}</nav>
 <div className={styles.actions}><form onSubmit={search} className={styles.search}><input aria-label="Tìm giày" placeholder="Tìm đôi giày của bạn" value={q} onChange={e=>setQ(e.target.value)}/><button aria-label="Tìm kiếm"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg></button></form>
 <Link to={dataUser?._id?'/info':'/login'} className={styles.account} aria-label="Tài khoản"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/></svg></Link>
 <Link to="/cart" className={styles.bag} aria-label={`Giỏ hàng, ${count} sản phẩm`}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M4 7h16l1 15H3L4 7Z"/><path d="M8 8V5a4 4 0 0 1 8 0v3"/></svg>{count>0&&<span>{count}</span>}</Link>
 <button className={styles.menu} aria-label="Mở menu" onClick={()=>setOpen(true)}><svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path d="M3 7h18M3 12h18M3 17h18"/></svg></button></div></div>
 <Offcanvas show={open} onHide={()=>setOpen(false)} placement="end"><Offcanvas.Header closeButton><Offcanvas.Title>URBAN SOLE</Offcanvas.Title></Offcanvas.Header><Offcanvas.Body><form onSubmit={search} className={styles.mobileSearch}><input aria-label="Tìm sản phẩm" value={q} onChange={e=>setQ(e.target.value)} placeholder="Tìm giày…"/><button>Tìm</button></form><nav className={styles.mobileNav}>{links.map(([to,label])=><Link key={to} to={to} onClick={()=>setOpen(false)}>{label}</Link>)}<Link to={dataUser?._id?'/info':'/login'}>Tài khoản</Link>{dataUser?.isAdmin&&<Link to="/admin">Quản trị cửa hàng</Link>}{dataUser?._id&&<button onClick={logout}>Đăng xuất</button>}</nav></Offcanvas.Body></Offcanvas></header>;
}
