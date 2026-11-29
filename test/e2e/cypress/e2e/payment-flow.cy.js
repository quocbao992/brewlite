describe('Luồng E2E Production: Đăng nhập, Chọn món và Xác nhận thanh toán', () => {
  const BASE_URL = Cypress.config('baseUrl') || 'http://localhost:3000';

  beforeEach(() => {
    cy.visit(BASE_URL);
  });

  it('Khách hàng hoàn tất toàn bộ quy trình mua hàng trên hệ thống thật', () => {

    // ===============================================
    // KHAI BÁO LẮNG NGHE (SPY) & MOCK TỶ LỆ THÀNH CÔNG 100% CHO E2E
    // ===============================================
    cy.intercept('POST', '**/api/v1/auth/login*').as('loginApi');
    cy.intercept('GET', '**/api/v1/categories*').as('getCategories');
    cy.intercept('GET', '**/api/v1/products*').as('getProducts');
    cy.intercept('POST', '**/api/v1/orders/checkout*').as('checkoutReq');
    cy.intercept('POST', '**/api/v1/payments/request*').as('paymentRequestReq');
    cy.intercept('GET', '**/api/v1/orders*').as('getOrdersList');

    // Ép /mock-gateway/pay luôn trả về SUCCESS trong E2E (tránh dính 40% fail ngẫu nhiên từ success-rate=0.6)
    cy.intercept('GET', '**/mock-gateway/pay*', {
      statusCode: 200,
      body: { simulatedResult: 'SUCCESS', status: 'SUCCESS', message: 'Thanh toán thành công' }
    }).as('mockGatewayPay');

    // ===============================================
    // BƯỚC 0: ĐĂNG NHẬP VỚI TÀI KHOẢN CUSTOMER THẬT (TỪ DATASEEDER)
    // ===============================================
    cy.contains('Đăng nhập').click({ force: true });
    cy.wait(2000);

    cy.get('input[type="text"]').should('be.visible').clear().type('customer01');
    cy.get('input[type="password"]').should('be.visible').clear().type('Customer@123');
    cy.get('button[type="submit"]').contains('Đăng nhập').click({ force: true });

    cy.wait('@loginApi').its('response.statusCode').should('be.oneOf', [200, 201]);
    cy.wait(2000);

    // ===============================================
    // BƯỚC 1: TẠI TRANG MENU - TÌM VÀ CHỌN MÓN THẬT TRONG DB
    // ===============================================
    cy.contains('a, button', 'Khám phá thực đơn').first().click({ force: true });
    cy.wait(2000);

    cy.get('body').then(($body) => {
      if ($body.find('input[placeholder="Tìm món (VD: cà phê, trà...)"]').length === 0) {
        cy.get('nav a, nav button, .bottom-nav a, .bottom-nav button').eq(1).click({ force: true });
        cy.wait(2000);
      }
    });

    cy.get('input[placeholder="Tìm món (VD: cà phê, trà...)"]')
      .should('be.visible')
      .clear()
      .type('Ca Phe');
    cy.get('button[type="submit"]').contains('Tìm kiếm').click({ force: true });

    cy.wait('@getProducts').its('response.statusCode').should('eq', 200);
    cy.wait(2000);

    cy.get('.product-grid').should('be.visible');
    cy.get('.product-grid button').first().click({ force: true });
    cy.wait(2000);

    cy.get('button').contains('Thêm vào giỏ hàng').click({ force: true });
    cy.wait(2000);

    // ===============================================
    // BƯỚC 2: TẠI TRANG GIỎ HÀNG - XÁC NHẬN MÓN
    // ===============================================
    cy.get('button.cart-btn').click({ force: true });
    cy.wait(2000);

    cy.get('button').contains('Tiến hành thanh toán').click({ force: true });

    // ===============================================
    // BƯỚC 3: TẠI TRANG CHECKOUT - XÁC NHẬN ĐẶT HÀNG
    // ===============================================
    cy.get('input[placeholder="VD: Bàn 04"]').clear().type('Ban 09');
    cy.get('textarea[placeholder="VD: Ít ngọt, nhiều đá, để riêng đá..."]').clear().type('Cypress auto test');

    cy.scrollTo('top');
    cy.wait(2000);
    cy.get('button').contains('Xác nhận đặt hàng').click({ force: true });

    cy.wait('@checkoutReq').then((checkoutInterception) => {
      expect(checkoutInterception.response.statusCode).to.be.oneOf([200, 201]);

      // Lấy orderId (số ID trong DB) và orderCode từ response của API checkout
      const resBody = checkoutInterception.response.body;
      const orderData = resBody?.data || resBody;
      const orderId = orderData?.id || orderData?.orderId;
      const orderCode = orderData?.orderCode || '';
      const amount = orderData?.totalAmount || '';

      cy.wait(2000);

      // Kiểm tra màn hình QR hiển thị đúng trước khi chuyển sang trang cổng thanh toán
      cy.contains('Quét mã QR bằng điện thoại để mở trang xác nhận thanh toán').should('be.visible');

      // ===============================================
      // BƯỚC 4: MỞ /mock-gateway VỚI ĐÚNG orderId VÀ XÁC NHẬN THANH TOÁN
      // ===============================================
      cy.visit(`${BASE_URL}/mock-gateway?orderId=${orderId}&orderCode=${orderCode}&amount=${amount}`);
      cy.wait(2000);

      // Đảm bảo thông tin đơn hàng đã load xong và không báo thiếu mã đơn
      cy.contains('CỔNG THANH TOÁN BREWLITE COFFEE & TEA').should('be.visible');
      cy.contains('Thiếu thông tin mã đơn hàng').should('not.exist');

      // Nhấn nút "Tôi đã hoàn tất thanh toán"
      cy.get('button')
        .contains('Tôi đã hoàn tất thanh toán')
        .scrollIntoView()
        .should('be.visible')
        .click({ force: true });

      cy.wait('@mockGatewayPay').its('response.statusCode').should('eq', 200);
      cy.contains('Thanh toán thành công! Trạng thái đơn hàng đã được cập nhật.', { timeout: 10000 }).should('be.visible');
      cy.wait(2000);
    });

    // ===============================================
    // BƯỚC 5: QUAY VỀ TRANG CHỦ & KIỂM TRA ĐƠN HÀNG ĐÃ THANH TOÁN
    // ===============================================
    cy.contains('a', 'Quay về trang chủ BrewLite Coffee & Tea').click({ force: true });
    cy.wait(2000);

    // Mở tab Đơn hàng trên thanh điều hướng
    cy.get('body').then(($body) => {
      if ($body.find('button:contains("Đơn hàng"), a:contains("Đơn hàng")').length > 0) {
        cy.contains('button, a', 'Đơn hàng').first().click({ force: true });
      } else {
        cy.get('nav a, nav button, .bottom-nav a, .bottom-nav button').eq(2).click({ force: true });
      }
    });

    cy.wait('@getOrdersList').its('response.statusCode').should('eq', 200);
    cy.contains('Đã thanh toán').should('be.visible');
    cy.wait(3000);
  });
});