import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import Header from '../Components/Header';
import Footer from '../Components/Footer';
import request from '../Config/api';
import styles from '../Styles/DetailProducts.module.scss';
import { useStore } from '../hooks/useStore';

const money = (value) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value);
const stockLabels = { in_stock: 'Còn hàng', unavailable: 'Tạm hết hàng', unknown: 'Chưa xác minh tồn kho' };
const imageUrl = (url) => url?.startsWith('/') ? `${(process.env.REACT_APP_SERVER || '').replace(/\/$/, '')}${url}` : url;

function ProductImage({ image, className, priority = false, decorative = false }) {
    const [failed, setFailed] = useState(false);
    if (!image?.url || failed) return <div className={`${className || ''} ${styles.imageFallback}`} role="img" aria-label="Ảnh sản phẩm chưa khả dụng">Chưa có ảnh</div>;
    return <img className={className} src={imageUrl(image.url)} alt={decorative ? '' : image.alt}
        width={image.width || 800} height={image.height || 800} loading={priority ? 'eager' : 'lazy'}
        decoding="async" onError={() => setFailed(true)} />;
}

export default function DetailProducts() {
    const { id: routeId } = useParams();
    const id = routeId?.toLowerCase();
    const [params, setParams] = useSearchParams();
    const [loaded, setLoaded] = useState(null);
    const [error, setError] = useState(null);
    const [revision, setRevision] = useState(0);
    const [imageSelection, setImageSelection] = useState({ key: '', index: 0 });
    const [related, setRelated] = useState(null);
    const [relatedRevision, setRelatedRevision] = useState(0);
    const { setDataCart, dataUser } = useStore();
    const ownerEmail = useRef(dataUser?.email);
    ownerEmail.current = dataUser?.email;
    const adding = useRef(false);
    const [addState, setAddState] = useState(null);
    const product = loaded?.id?.toLowerCase() === id ? loaded : null;
    const variantParam = params.get('variant')?.toLowerCase();
    const colorParam = params.get('colorway')?.toLowerCase();
    const linkedColor = product?.colorways.find((color) => color.sizes.some((size) => size.variantId === variantParam));
    const colorway = product?.colorways.find((color) => color.id === colorParam) || (!colorParam && linkedColor) || product?.colorways[0];
    const selectedSize = colorway?.sizes.find((size) => size.variantId === variantParam);
    const invalidChoice = product && ((colorParam && !product.colorways.some((color) => color.id === colorParam)) || (variantParam && !selectedSize));
    const gallery = colorway?.gallery.length ? colorway.gallery : product?.gallery || [];
    const galleryKey = `${id}:${colorway?.id || 'legacy'}`;
    const imageIndex = imageSelection.key === galleryKey ? imageSelection.index : 0;
    const activeImage = Math.min(imageIndex, Math.max(0, gallery.length - 1));
    const colorStock = colorway?.sizes.some((size) => size.availability === 'in_stock') ? 'in_stock'
        : colorway?.sizes.some((size) => size.availability === 'unknown') ? 'unknown' : colorway ? 'unavailable' : product?.availability;
    const availability = selectedSize?.availability || colorStock || 'unknown';
    const prices = colorway?.sizes.map((size) => size.unitPrice) || [];
    const price = selectedSize ? { min: selectedSize.unitPrice, max: selectedSize.unitPrice }
        : prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : product?.price;
    const relatedKey = `${id}:${selectedSize?.variantId || ''}`;
    const canAdd = product?.purchaseEnabled === true && selectedSize?.availability === 'in_stock' && !invalidChoice;
    const purchaseNotice = addState?.key === relatedKey ? addState : null;

    useEffect(() => {
        const controller = new AbortController();
        setLoaded(null); setError(null);
        window.scrollTo(0, 0);
        request.get(`/api/catalog/products/${encodeURIComponent(id)}`, { signal: controller.signal })
            .then((response) => { if (!controller.signal.aborted) setLoaded(response.data.product); })
            .catch((failure) => { if (!controller.signal.aborted) setError({ id, notFound: failure.response?.status === 404 }); });
        return () => controller.abort();
    }, [id, revision]);

    useEffect(() => {
        if (!product) return undefined;
        const controller = new AbortController();
        setRelated({ key: relatedKey, loading: true });
        request.get('/api/recommendations/products', { params: { productId: id, mode: 'related', limit: 6,
            ...(selectedSize ? { variantId: selectedSize.variantId } : {}) }, signal: controller.signal })
            .then((response) => { if (!controller.signal.aborted) setRelated({ key: relatedKey, ...response.data }); })
            .catch(() => { if (!controller.signal.aborted) setRelated({ key: relatedKey, error: true }); });
        return () => controller.abort();
    }, [id, product, relatedKey, selectedSize, relatedRevision]);

    function selectColor(next) {
        const nextParams = new URLSearchParams(params);
        nextParams.set('colorway', next.id);
        const match = next.sizes.find((size) => size.sizeOptionId === selectedSize?.sizeOptionId && size.availability === 'in_stock');
        if (match) nextParams.set('variant', match.variantId); else nextParams.delete('variant');
        setParams(nextParams, { replace: true });
    }
    function selectSize(size) {
        const nextParams = new URLSearchParams(params);
        nextParams.set('colorway', colorway.id); nextParams.set('variant', size.variantId);
        setParams(nextParams, { replace: true });
    }
    async function addToCart() {
        if (!canAdd || adding.current) return;
        adding.current = true;
        setAddState({ key: relatedKey, pending: true });
        try {
            const response = await request.post('/api/cart/items', {
                productId: product.id, variantId: selectedSize.variantId, quantity: 1,
            }, { validateStatus: (status) => status >= 200 && status < 500 });
            if (!response || response.status >= 400) {
                setAddState({ key: relatedKey, error: true,
                    login: !response || [401, 403].includes(response.status),
                    message: !response || [401, 403].includes(response.status)
                        ? 'Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.'
                        : response.data?.message || 'Chưa thể thêm lựa chọn này vào giỏ hàng.' });
                return;
            }
            if (!response.data?.cart || response.status < 200 || response.status >= 300) throw new Error('Unconfirmed cart response');
            if (response.data?.cart?.user === ownerEmail.current) setDataCart([response.data.cart]);
            setAddState({ key: relatedKey, message: 'Đã thêm sản phẩm vào giỏ hàng.' });
        } catch {
            setAddState({ key: relatedKey, error: true,
                message: 'Chưa xác nhận được kết quả. Hãy kiểm tra giỏ hàng trước khi thử lại.' });
        } finally { adding.current = false; }
    }
    const changeImage = (direction) => setImageSelection({ key: galleryKey, index: (activeImage + direction + gallery.length) % gallery.length });
    const currentRelated = related?.key === relatedKey ? related : null;
    const heading = currentRelated?.returnedMode === 'same_brand' ? 'Thêm lựa chọn cùng thương hiệu'
        : currentRelated?.returnedMode === 'same_category' ? currentRelated?.meta?.categoryBasis === 'legacy_type'
            ? 'Khám phá cùng nhóm sản phẩm' : 'Khám phá cùng danh mục' : 'Có thể bạn cũng thích';

    return <><Header /><main className={styles.main} id="product-content">
        {!product ? <section className={styles.pageState} aria-busy={!error || error.id !== id}>
            {error?.id === id ? <><p className={styles.eyebrow}>URBAN SOLE</p><h1>{error.notFound ? 'Không tìm thấy sản phẩm' : 'Chưa tải được sản phẩm'}</h1>
                <p>{error.notFound ? 'Sản phẩm có thể đã ngừng hiển thị.' : 'Vui lòng kiểm tra kết nối và thử lại.'}</p>
                {!error.notFound && <button className={styles.secondaryButton} onClick={() => setRevision((value) => value + 1)}>Thử lại</button>}
                <Link to="/category">Khám phá bộ sưu tập</Link></>
                : <><div className={styles.skeleton} /><p role="status">Đang tải sản phẩm…</p></>}
        </section> : <>
            <nav className={styles.breadcrumbs} aria-label="Đường dẫn"><Link to="/">Trang chủ</Link><span aria-hidden="true">/</span>
                <Link to="/category">Bộ sưu tập</Link><span aria-hidden="true">/</span><span aria-current="page">{product.name}</span></nav>
            <div className={styles.productGrid}>
                <section className={styles.gallery} aria-label="Ảnh sản phẩm">
                    <figure className={styles.hero} tabIndex={0} onKeyDown={(event) => {
                        if (gallery.length > 1 && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
                            event.preventDefault(); changeImage(event.key === 'ArrowLeft' ? -1 : 1);
                        }
                    }}>
                        <ProductImage key={gallery[activeImage]?.url || 'empty'} image={gallery[activeImage]} className={styles.heroImage} priority />
                        {gallery.length > 1 && <div className={styles.galleryControls}>
                            <button aria-label="Ảnh trước" onClick={() => changeImage(-1)}>←</button>
                            <figcaption aria-live="polite" aria-atomic="true">{activeImage + 1} / {gallery.length}</figcaption>
                            <button aria-label="Ảnh tiếp theo" onClick={() => changeImage(1)}>→</button>
                        </div>}
                    </figure>
                    {gallery.length > 1 && <div className={styles.thumbnails} aria-label="Chọn ảnh">{gallery.map((image, index) =>
                        <button key={image.id} aria-label={`Xem ảnh ${index + 1}`} aria-pressed={index === activeImage}
                            onClick={() => setImageSelection({ key: galleryKey, index })}><ProductImage key={image.url} image={image} decorative /></button>)}</div>}
                </section>
                <section className={styles.productInfo} aria-labelledby="product-name">
                    <p className={styles.eyebrow}>{product.brand}</p><h1 id="product-name">{product.name}</h1>
                    <p className={styles.price} aria-live="polite">{price ? price.min === price.max ? money(price.min)
                        : `${money(price.min)} – ${money(price.max)}` : 'Chưa có giá xác nhận'}</p>
                    <div className={`${styles.stock} ${availability === 'in_stock' ? styles.inStock : styles.unconfirmed}`} role="status" aria-atomic="true">
                        <span aria-hidden="true" />{stockLabels[availability]}
                        {selectedSize && <span className={styles.stockSize}> · Size {selectedSize.label}</span>}
                    </div>
                    {invalidChoice && <p className={styles.notice} role="alert">Lựa chọn trong liên kết không còn khả dụng. Vui lòng chọn lại màu và kích cỡ.</p>}
                    <fieldset className={styles.optionGroup}><legend>Màu sắc{colorway ? ` · ${colorway.label}` : ''}</legend>
                        {product.colorways.length ? <div className={styles.colorOptions}>{product.colorways.map((color) =>
                            <button key={color.id} aria-pressed={color.id === colorway?.id} disabled={addState?.pending} onClick={() => selectColor(color)}>
                                {color.colors?.map((value, index) => /^#[0-9a-f]{6}$/i.test(value.swatch || '')
                                    ? <span key={index} className={styles.swatch} style={{ backgroundColor: value.swatch }} aria-hidden="true" /> : null)}
                                {color.label}{color.id === colorway?.id && <span aria-hidden="true"> ✓</span>}
                            </button>)}</div> : <p className={styles.helper}>Màu sắc chưa được xác nhận cho sản phẩm này.</p>}
                    </fieldset>
                    <fieldset className={styles.optionGroup}><legend>Kích cỡ{selectedSize ? ` · ${selectedSize.label}` : ''}</legend>
                        {colorway?.sizes.length ? <><div className={styles.sizeOptions}>{colorway.sizes.map((size) =>
                            <button key={size.variantId} disabled={size.availability !== 'in_stock' || addState?.pending} aria-pressed={selectedSize?.variantId === size.variantId}
                                aria-label={`Size ${size.label}${size.availability !== 'in_stock' ? ` — ${stockLabels[size.availability]}` : ''}`}
                                onClick={() => selectSize(size)}>{size.label}</button>)}</div>
                            <p className={styles.helper}>{selectedSize ? `SKU: ${selectedSize.sku}` : 'Chọn kích cỡ để xem giá và tình trạng tương ứng.'}</p></>
                            : <p className={styles.helper}>Chưa có kích cỡ được xác nhận. Không có lựa chọn sẵn để đặt mua.</p>}
                    </fieldset>
                    <div className={styles.purchase}><button disabled={!canAdd || addState?.pending} onClick={addToCart}
                        aria-busy={!!addState?.pending} aria-describedby="purchase-note">
                        {addState?.pending ? 'Đang thêm vào giỏ…' : product.purchaseEnabled ? 'Thêm vào giỏ hàng' : 'Chưa thể đặt mua trực tuyến'}
                    </button><p id="purchase-note" className={styles.helper}>{product.purchaseMessage}</p>
                        {purchaseNotice?.message && <div className={styles.cartFeedback} role={purchaseNotice.error ? 'alert' : 'status'}>
                            <p>{purchaseNotice.message}</p><Link to={purchaseNotice.login ? '/login' : '/cart'}>
                                {purchaseNotice.login ? 'Đăng nhập' : 'Xem giỏ hàng'}</Link>
                        </div>}
                    </div>
                    <div className={styles.detailNote}><span aria-hidden="true">↗</span><p>Chọn đôi giày phù hợp với bạn.<br /><Link to="/category">Tiếp tục khám phá bộ sưu tập</Link></p></div>
                </section>
            </div>
            <section className={styles.description} aria-labelledby="description-heading"><p className={styles.eyebrow}>THE DETAILS</p>
                <h2 id="description-heading">Thông tin sản phẩm</h2><p>{product.descriptionText || 'Thông tin chi tiết đang được cập nhật.'}</p></section>
            {currentRelated?.loading ? <p className={styles.relatedStatus} role="status">Đang tìm sản phẩm liên quan…</p>
                : currentRelated?.error ? <div className={styles.relatedStatus}><p>Gợi ý sản phẩm hiện chưa khả dụng.</p>
                    <button className={styles.secondaryButton} onClick={() => setRelatedRevision((value) => value + 1)}>Tải lại gợi ý</button></div>
                    : currentRelated?.items?.length > 0 && <section className={styles.related} aria-labelledby="related-heading">
                        <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>KEEP EXPLORING</p><h2 id="related-heading">{heading}</h2></div><Link to="/category">Xem bộ sưu tập →</Link></div>
                        <div className={styles.relatedGrid}>{currentRelated.items.map((item) => <article key={item.id} className={styles.relatedCard}>
                            <Link to={item.href} className={styles.relatedImage}><ProductImage key={item.image?.url} image={item.image} /><span aria-hidden="true">↗</span></Link>
                            <p className={styles.relatedBrand}>{item.brand?.label || 'Urban Sole'}</p><Link to={item.href}><h3>{item.name}</h3></Link>
                            <p>{item.price.min === item.price.max ? money(item.price.min) : `Từ ${money(item.price.min)}`}</p>
                            {item.availability === 'unknown' && <span className={styles.relatedAvailability}>Tồn kho chưa xác minh</span>}
                        </article>)}</div>
                    </section>}
        </>}
    </main><Footer /></>;
}
