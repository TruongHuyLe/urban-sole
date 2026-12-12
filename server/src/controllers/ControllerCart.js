const modelCart = require('../models/ModelCart');
const modelUser = require('../models/ModelUser');
const { jwtDecode } = require('jwt-decode');
const { addItem } = require('../services/cart');
const { SearchError } = require('../utils/search');

class ControllerCart {
    async AddItem(req, res) {
        res.set('Cache-Control', 'no-store');
        try {
            const cart = await addItem(req.user, req.body);
            return res.status(200).json({ message: 'Đã thêm sản phẩm vào giỏ hàng.', cart });
        } catch (error) {
            const messages = {
                UNAUTHENTICATED: 'Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.',
                INSUFFICIENT_STOCK: 'Số lượng hiện có đã thay đổi. Vui lòng kiểm tra lại lựa chọn.',
                VARIANT_UNAVAILABLE: 'Lựa chọn này hiện không còn khả dụng.',
                PRODUCT_NOT_PURCHASABLE: 'Sản phẩm này hiện chưa hỗ trợ đặt mua.',
                PRODUCT_NOT_FOUND: 'Sản phẩm không còn hiển thị.',
            };
            return res.status(error instanceof SearchError ? error.status : 503).json({
                code: error instanceof SearchError ? error.code : 'CART_UNAVAILABLE',
                message: messages[error.code] || 'Chưa thể cập nhật giỏ hàng. Vui lòng kiểm tra và thử lại.',
            });
        }
    }
    async AddToCart(req, res) {
        try {
            const token = req.cookies.Token;
            if (!token) {
                return res.status(401).json({ message: 'Không có token, vui lòng đăng nhập lại!' });
            }

            const decoded = jwtDecode(token);
            const { nameProduct, quantityProduct, priceProduct, imgProduct, size, type } = req.body;

            if (!nameProduct || !quantityProduct || !priceProduct || !imgProduct || !size || !type) {
                return res.status(400).json({ message: 'Dữ liệu không đầy đủ!' });
            }

            const dataUser = await modelCart.findOne({ user: decoded.email });
            const dataUser2 = await modelUser.findOne({ email: decoded.email });

            if (dataUser) {
                const updatedCart = await modelCart.findOneAndUpdate(
                    { user: decoded.email },
                    {
                        $push: {
                            products: {
                                nameProduct: nameProduct,
                                quantity: quantityProduct,
                                price: priceProduct,
                                size: size,
                                img: imgProduct,
                                type: type,
                            },
                        },
                        $inc: {
                            sumprice: priceProduct * quantityProduct,
                        },
                        $set: {},
                    },
                    { new: true },
                );

                if (updatedCart) {
                    return res.status(200).json({ message: 'Thêm Vào Giỏ Hàng Thành Công !!!' });
                }
            } else {
                const newCart = new modelCart({
                    products: [
                        {
                            nameProduct: nameProduct,
                            quantity: quantityProduct,
                            price: priceProduct,
                            size: size,
                            img: imgProduct,
                            type: type,
                        },
                    ],
                    sumprice: priceProduct * quantityProduct,
                    user: decoded.email,
                    phone: dataUser2.phone,
                });

                await newCart.save();
                return res.status(200).json({ message: 'Thêm Vào Giỏ Hàng Thành Công !!!' });
            }
        } catch (err) {
            return res.status(500).json({ message: 'Có Lỗi Xảy Ra !!!', error: err.message });
        }
    }
    async GetCart(req, res) {
        const token = req.cookies;
        const decoded = jwtDecode(token.Token);
        modelCart.find({ user: decoded.email }).then((dataCart) => {
            return res.status(200).json(dataCart);
        });
    }
    async DeleteCart(req, res) {
        try {
            const token = req.cookies.Token;
            if (!token) {
                return res.status(401).json({ message: 'Không có token, vui lòng đăng nhập lại!' });
            }

            const decoded = jwtDecode(token);
            const { id } = req.body;

            if (!id) {
                return res.status(400).json({ message: 'ID sản phẩm không hợp lệ!' });
            }

            const cart = await modelCart.findOne({ user: decoded.email });

            if (cart) {
                const productIndex = cart.products.findIndex((product) => product._id.toString() === id);
                if (productIndex > -1) {
                    const removedProduct = cart.products[productIndex];

                    cart.sumprice -= removedProduct.price * removedProduct.quantity;

                    cart.products.splice(productIndex, 1);

                    await cart.save();

                    return res.status(200).json({ message: 'Xóa Sản Phẩm Thành Công !!!' });
                } else {
                    return res.status(404).json({ message: 'Sản phẩm không tồn tại trong giỏ hàng!' });
                }
            } else {
                return res.status(404).json({ message: 'Không tìm thấy giỏ hàng!' });
            }
        } catch (err) {
            return res.status(500).json({ message: 'Có Lỗi Xảy Ra !!!', error: err.message });
        }
    }

    async updateInfoCart(req, res) {
        const { name, phone, address } = req.body;
        if (!name || !phone || !address) {
            return res.status(400).json({ message: 'Dữ liệu không đầy đủ' });
        }

        const token = req.cookies.Token;
        const decoded = jwtDecode(token);
        const dataUser = await modelCart.findOne({ user: decoded.email });
        if (dataUser) {
            const updatedCart = await modelCart.findOneAndUpdate({ user: decoded.email }, { name, phone, address });
            return res.status(200).json({ message: 'Cập nhật thông tin giỏ hàng thành công', updatedCart });
        }
    }
}

module.exports = new ControllerCart();
