import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import DetailProducts from './DetailProducts';
import request from '../Config/api';
import { useStore } from '../hooks/useStore';

jest.mock('../Config/api', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../hooks/useStore', () => ({ useStore: jest.fn() }));
jest.mock('../Components/Header', () => () => <header>Urban Sole</header>);
jest.mock('../Components/Footer', () => () => <footer>Urban Sole footer</footer>);
const image = (id) => ({ id, url: `/uploads/${id}.jpg`, alt: `${id} shoe`, width: 800, height: 800 });
const modern = { id: 'a', name: 'Runner One', brand: 'Urban', descriptionText: 'Verified product details.',
    gallery: [image('front'), image('side')], source: 'variant_catalog', availability: 'in_stock', price: { min: 1000, max: 2000 },
    purchaseEnabled: true, purchaseMessage: 'Chọn kích cỡ còn hàng để thêm vào giỏ.',
    colorways: [{ id: 'red', label: 'Đỏ', colors: [{ label: 'Red', swatch: '#ff0000' }], gallery: [image('front'), image('side')],
        sizes: [{ variantId: 'red40', sizeOptionId: '40', label: 'EU 40', sku: 'RED-40', unitPrice: 1000, availability: 'in_stock' },
            { variantId: 'red42', sizeOptionId: '42', label: 'EU 42', sku: 'RED-42', unitPrice: 2000, availability: 'unavailable' }] },
    { id: 'blue', label: 'Xanh', colors: [{ label: 'Blue', swatch: '#0000ff' }], gallery: [image('blue')],
        sizes: [{ variantId: 'blue42', sizeOptionId: '42', label: 'EU 42', sku: 'BLUE-42', unitPrice: 3000, availability: 'in_stock' }] }] };
const legacy = { ...modern, id: 'b', name: 'Legacy Two', colorways: [], availability: 'unknown', source: 'legacy_catalog',
    purchaseEnabled: false,
    descriptionText: '<img src=x onerror=alert(1)>', gallery: [image('legacy')], price: { min: 1500, max: 1500 } };
function Location() { return <output data-testid="location">{useLocation().search}</output>; }
function setup(path = '/product/a/runner') {
    return render(<MemoryRouter initialEntries={[path]}><Link to="/product/b/legacy">Next product</Link><Location />
        <Routes><Route path="/product/:id/:slug" element={<DetailProducts />} /></Routes></MemoryRouter>);
}
beforeEach(() => {
    window.scrollTo = jest.fn();
    request.get.mockReset();
    request.post.mockReset();
    useStore.mockReturnValue({ dataUser: { email: 'buyer@example.test' }, setDataCart: jest.fn() });
    request.get.mockImplementation((url) => Promise.resolve(url.includes('/products/')
        ? { data: { product: url.endsWith('/b') ? legacy : modern } }
        : { data: { items: [], returnedMode: 'related' } }));
});

test('gallery navigation has distinct previous/next actions and selectable thumbnails', async () => {
    setup(); await screen.findByRole('heading', { name: 'Runner One' });
    expect(screen.getByRole('img', { name: 'front shoe' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh tiếp theo' }));
    expect(screen.getByRole('img', { name: 'side shoe' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ảnh trước' }));
    expect(screen.getByRole('img', { name: 'front shoe' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xem ảnh 2' }));
    expect(screen.getByRole('button', { name: 'Xem ảnh 2' })).toHaveAttribute('aria-pressed', 'true');
});

test('size selection updates URL/SKU; color changes clear incompatible size and change images', async () => {
    setup(); await screen.findByRole('heading', { name: 'Runner One' });
    expect(screen.getByRole('button', { name: /Size EU 42/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Size EU 40' }));
    expect(screen.getByText('SKU: RED-40')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('variant=red40');
    fireEvent.click(screen.getByRole('button', { name: /Xanh/ }));
    expect(screen.queryByText('SKU: RED-40')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).not.toHaveTextContent('variant=');
    expect(screen.getByRole('img', { name: 'blue shoe' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Size EU 42' }));
    expect(screen.getByText('SKU: BLUE-42')).toBeInTheDocument();
    await waitFor(() => expect(request.get).toHaveBeenCalledWith('/api/recommendations/products', expect.objectContaining({ params: expect.objectContaining({ variantId: 'blue42' }) })));
});

test('legacy data displays unknown stock, no invented sizes/colors, and text-only description', async () => {
    setup('/product/b/legacy'); await screen.findByRole('heading', { name: 'Legacy Two' });
    expect(screen.getByText('Chưa xác minh tồn kho')).toBeInTheDocument();
    expect(screen.getByText('Màu sắc chưa được xác nhận cho sản phẩm này.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Size/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chưa thể đặt mua trực tuyến' })).toBeDisabled();
    expect(document.querySelector('[onerror]')).toBeNull();
});

test('invalid and unavailable variant deep links are explained without selecting another size', async () => {
    setup('/product/a/runner?variant=missing'); await screen.findByRole('heading', { name: 'Runner One' });
    expect(screen.getByRole('alert')).toHaveTextContent('Vui lòng chọn lại');
    expect(screen.getByRole('button', { name: 'Size EU 40' })).toHaveAttribute('aria-pressed', 'false');
});

test('optional recommendation failures do not hide PDP and can be retried', async () => {
    request.get.mockImplementation((url) => url.includes('/products/') ? Promise.resolve({ data: { product: modern } }) : Promise.reject(new Error('offline')));
    setup(); await screen.findByRole('heading', { name: 'Runner One' });
    await screen.findByText('Gợi ý sản phẩm hiện chưa khả dụng.');
    expect(screen.getByRole('button', { name: 'Tải lại gợi ý' })).toBeEnabled();
});

test('late product responses cannot overwrite a newly visited product', async () => {
    let resolveOld;
    request.get.mockImplementation((url) => url.endsWith('/a') ? new Promise((resolve) => { resolveOld = resolve; })
        : Promise.resolve(url.endsWith('/b') ? { data: { product: legacy } } : { data: { items: [] } }));
    setup();
    fireEvent.click(screen.getByRole('link', { name: 'Next product' }));
    await screen.findByRole('heading', { name: 'Legacy Two' });
    await act(async () => { resolveOld({ data: { product: modern } }); });
    expect(screen.queryByRole('heading', { name: 'Runner One' })).not.toBeInTheDocument();
});

test('uppercase real ObjectIds load the canonical product and valid selection', async () => {
    const product = { ...modern, id: 'aaaaaaaaaaaaaaaaaaaaaaaa', colorways: [{ ...modern.colorways[0],
        id: 'cccccccccccccccccccccccc', sizes: [{ ...modern.colorways[0].sizes[0], variantId: 'dddddddddddddddddddddddd' }] }] };
    request.get.mockImplementation((url) => Promise.resolve(url.includes('/products/') ? { data: { product } } : { data: { items: [] } }));
    setup('/product/AAAAAAAAAAAAAAAAAAAAAAAA/runner?colorway=CCCCCCCCCCCCCCCCCCCCCCCC&variant=DDDDDDDDDDDDDDDDDDDDDDDD');
    await screen.findByRole('heading', { name: 'Runner One' });
    expect(screen.getByText('SKU: RED-40')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' })).toBeEnabled();
    expect(request.get).toHaveBeenCalledWith('/api/catalog/products/aaaaaaaaaaaaaaaaaaaaaaaa', expect.anything());
});

test('cart requires an available explicit selection and submits IDs, never a browser price', async () => {
    const cart = { user: 'buyer@example.test', products: [{ variantId: 'red40', quantity: 1 }], sumprice: 1000 };
    let finish;
    request.post.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    setup(); await screen.findByRole('heading', { name: 'Runner One' });
    const button = screen.getByRole('button', { name: 'Thêm vào giỏ hàng' });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Size EU 40' }));
    fireEvent.click(button); fireEvent.click(button);
    expect(request.post).toHaveBeenCalledTimes(1);
    expect(request.post).toHaveBeenCalledWith('/api/cart/items', { productId: 'a', variantId: 'red40', quantity: 1 }, expect.anything());
    expect(screen.getByRole('button', { name: 'Đang thêm vào giỏ…' })).toBeDisabled();
    await act(async () => finish({ status: 200, data: { cart } }));
    expect(screen.getByText('Đã thêm sản phẩm vào giỏ hàng.')).toBeInTheDocument();
    expect(useStore().setDataCart).toHaveBeenCalledWith([cart]);
});

test('login and stock conflicts are surfaced without claiming success', async () => {
    request.post.mockResolvedValue({ status: 401, data: {} });
    setup(); await screen.findByRole('heading', { name: 'Runner One' });
    fireEvent.click(screen.getByRole('button', { name: 'Size EU 40' }));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }));
    await screen.findByRole('link', { name: 'Đăng nhập' });
    expect(screen.queryByText('Đã thêm sản phẩm vào giỏ hàng.')).not.toBeInTheDocument();
    request.post.mockResolvedValue({ status: 409, data: { message: 'Số lượng hiện có đã thay đổi.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Số lượng hiện có đã thay đổi.');
    expect(useStore().setDataCart).not.toHaveBeenCalled();
});

test('unavailable variant deep links cannot authorize adding an item', async () => {
    setup('/product/a/runner?variant=red42'); await screen.findByRole('heading', { name: 'Runner One' });
    expect(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' })).toBeDisabled();
    expect(request.post).not.toHaveBeenCalled();
});
