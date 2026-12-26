from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from accounts.models import Position
from organizations.models import DonVi, KhoiKhuVuc


class AccountsAuthenticationTests(APITestCase):
    """
    Test suite cho Issue #8: Django Authentication & Quản lý phiên JWT.
    Kiểm tra toàn diện: Đăng nhập (thành công/thất bại/inactive), Refresh Token, Profile, Logout Blacklist.
    """

    def setUp(self):
        provider = patch("accounts.views.check_alpaca_auth", return_value={"success": False})
        provider.start()
        self.addCleanup(provider.stop)
        UserModel = get_user_model()
        khoi = KhoiKhuVuc.objects.create(ten="Khối Hỗ trợ")
        latest_stt = DonVi.objects.order_by("-stt_uu_tien").values_list("stt_uu_tien", flat=True).first() or 0
        self.don_vi = DonVi.objects.create(khoi=khoi, stt_uu_tien=latest_stt + 1, ten="Ban Pháp Chế")
        self.chuc_vu = Position.objects.create(
            display_order=Position.get_next_display_order(), name="Chuyên viên chính"
        )

        # 1. Tạo user chuẩn
        self.password = "Secr3tP@ssword"
        self.user = UserModel.objects.create_user(
            username="canbo_test",
            email="canbo_test@donvi.gov.vn",
            password=self.password,
            ho_ten="Văn Thư Kiểm Thử",
            don_vi=self.don_vi,
            chuc_vu=self.chuc_vu,
            is_active=True,
        )

        # 2. Tạo user bị khóa (inactive)
        self.inactive_user = UserModel.objects.create_user(
            username="inactive_test",
            email="inactive@donvi.gov.vn",
            password=self.password,
            don_vi=self.don_vi,
            chuc_vu=self.chuc_vu,
            is_active=False,
        )

        self.login_url = reverse("accounts:login")
        self.refresh_url = reverse("accounts:token_refresh")
        self.profile_url = reverse("accounts:profile")
        self.logout_url = reverse("accounts:logout")

    def test_login_success(self):
        """Đăng nhập thành công với username và password chính xác."""
        response = self.client.post(
            self.login_url,
            {"username": "canbo_test", "password": self.password},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertTrue(data.get("success"))
        self.assertIn("token", data)
        self.assertIn("access", data)
        self.assertIn("refresh", data)
        self.assertIn("user", data)
        self.assertEqual(data["user"]["username"], "canbo_test")
        self.assertEqual(data["user"]["fullName"], "Văn Thư Kiểm Thử")
        self.assertEqual(data["user"]["role"], "staff")

    def test_login_wrong_password(self):
        """Đăng nhập thất bại khi nhập sai mật khẩu -> HTTP 401."""
        response = self.client.post(
            self.login_url,
            {"username": "canbo_test", "password": "WrongPassword@999"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        data = response.json()
        self.assertFalse(data.get("success"))
        self.assertIn("error", data)

    def test_login_nonexistent_user(self):
        """Đăng nhập thất bại khi tài khoản không tồn tại -> HTTP 401."""
        response = self.client.post(
            self.login_url,
            {"username": "user_khong_ton_tai", "password": self.password},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        data = response.json()
        self.assertFalse(data.get("success"))

    def test_login_inactive_user(self):
        """Tài khoản bị vô hiệu hóa (is_active=False) bị từ chối -> HTTP 403."""
        response = self.client.post(
            self.login_url,
            {"username": "inactive_test", "password": self.password},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        data = response.json()
        self.assertFalse(data.get("success"))

    def test_login_missing_credentials(self):
        """Thiếu username hoặc password -> HTTP 400 Bad Request."""
        response = self.client.post(
            self.login_url,
            {"username": "", "password": ""},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_token_refresh(self):
        """Làm mới Access Token bằng Refresh Token hợp lệ -> HTTP 200 + token mới."""
        refresh = RefreshToken.for_user(self.user)
        response = self.client.post(
            self.refresh_url,
            {"refresh": str(refresh)},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertIn("access", data)

    def test_profile_authenticated(self):
        """User có token hợp lệ xem được thông tin cá nhân qua Header Bearer."""
        refresh = RefreshToken.for_user(self.user)
        access_token = str(refresh.access_token)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        response = self.client.get(self.profile_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["username"], "canbo_test")
        self.assertEqual(data["fullName"], "Văn Thư Kiểm Thử")
        self.assertEqual(data["unit"], "Ban Pháp Chế")
        self.assertEqual(data["roleTitle"], "Chuyên viên chính")

    def test_profile_unauthenticated(self):
        """Không gửi Bearer Token -> HTTP 401 Unauthorized."""
        response = self.client.get(self.profile_url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_logout_blacklists_token(self):
        """Đăng xuất thành công và đưa Refresh Token vào Blacklist."""
        refresh = RefreshToken.for_user(self.user)
        access_token = str(refresh.access_token)
        refresh_str = str(refresh)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
        response = self.client.post(
            self.logout_url,
            {"refresh": refresh_str},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.json().get("success"))

        # Kiểm tra thử dùng lại Refresh Token đã bị blacklist -> Bị từ chối
        refresh_response = self.client.post(
            self.refresh_url,
            {"refresh": refresh_str},
            format="json",
        )
        self.assertEqual(refresh_response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_staffs_view_unauthenticated(self):
        """Chưa đăng nhập gọi /api/accounts/staffs/ phải bị từ chối -> HTTP 401."""
        response = self.client.get("/api/accounts/staffs/")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_staffs_view_authenticated(self):
        """Đã đăng nhập gọi /api/accounts/staffs/ trả danh sách cán bộ đang hoạt động -> HTTP 200."""
        refresh = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
        response = self.client.get("/api/accounts/staffs/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertIsInstance(data, list)
        usernames = [u["username"] for u in data]
        self.assertIn("canbo_test", usernames)
        self.assertNotIn("inactive_test", usernames)

    def test_staffs_view_filter_by_department(self):
        """Lọc cán bộ theo ?department= đúng phòng ban."""
        refresh = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
        response = self.client.get("/api/accounts/staffs/?department=Ban Pháp Chế")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertTrue(any(u["username"] == "canbo_test" for u in data))

        # Lọc phòng ban không tồn tại -> danh sách rỗng
        response_empty = self.client.get("/api/accounts/staffs/?department=PhongKhongTonTai")
        self.assertEqual(response_empty.status_code, status.HTTP_200_OK)
        self.assertEqual(response_empty.json(), [])

    def test_staffs_view_invalid_don_vi_id(self):
        """Truyền ?don_vi_id= không phải số (ví dụ 'abc') -> HTTP 400 Bad Request."""
        refresh = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
        response = self.client.get("/api/accounts/staffs/?don_vi_id=abc")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("error", response.json())

    def test_staffs_view_filter_by_don_vi_id(self):
        """Lọc cán bộ theo ?don_vi_id= hợp lệ -> HTTP 200 OK và đúng chuẩn key DDL."""
        refresh = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")
        response = self.client.get(f"/api/accounts/staffs/?don_vi_id={self.don_vi.id}")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertTrue(any(u["username"] == "canbo_test" for u in data))
        first_item = data[0]
        # Kiểm tra đầy đủ key chuẩn theo DDL (không dùng key cũ thừa thãi)
        self.assertIn("ho_ten", first_item)
        self.assertIn("don_vi_ten", first_item)
        self.assertIn("chuc_vu_ten", first_item)
        self.assertIn("don_vi_id", first_item)
        self.assertIn("chuc_vu_id", first_item)
        self.assertIn("group_ids", first_item)
        self.assertIn("group_names", first_item)

    def test_staffs_view_filter_by_group_and_combine_union(self):
        """Lọc cán bộ theo ?group_ids= và ?combine=union giữa phòng ban + nhóm quyền."""
        from django.contrib.auth.models import Group

        UserModel = get_user_model()
        latest_stt = DonVi.objects.order_by("-stt_uu_tien").values_list("stt_uu_tien", flat=True).first() or 0
        other_dv = DonVi.objects.create(
            khoi=self.don_vi.khoi,
            stt_uu_tien=latest_stt + 1,
            ten="Phòng Tổng Hợp",
        )
        group_bgd = Group.objects.create(name="Ban Giám Đốc Test")
        group_user = UserModel.objects.create_user(
            username="bgd_staff_test",
            password="Password@123",
            ho_ten="Cán bộ Nhóm BGĐ",
            don_vi=other_dv,
            chuc_vu=self.chuc_vu,
            is_active=True,
        )
        group_user.groups.add(group_bgd)

        refresh = RefreshToken.for_user(self.user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh.access_token}")

        # 1. Invalid group_id -> 400
        bad_res = self.client.get("/api/accounts/staffs/?group_id=abc")
        self.assertEqual(bad_res.status_code, status.HTTP_400_BAD_REQUEST)

        # 2. Lọc theo group_ids
        grp_res = self.client.get(f"/api/accounts/staffs/?group_ids={group_bgd.id}")
        self.assertEqual(grp_res.status_code, status.HTTP_200_OK)
        grp_usernames = [u["username"] for u in grp_res.json()]
        self.assertEqual(grp_usernames, ["bgd_staff_test"])

        # 3. Kết hợp union: Ban Pháp Chế + Ban Giám Đốc Test
        union_res = self.client.get(
            f"/api/accounts/staffs/?departments=Ban Pháp Chế&group_ids={group_bgd.id}&combine=union"
        )
        self.assertEqual(union_res.status_code, status.HTTP_200_OK)
        union_usernames = [u["username"] for u in union_res.json()]
        self.assertIn("canbo_test", union_usernames)
        self.assertIn("bgd_staff_test", union_usernames)
        self.assertEqual(len(union_usernames), len(set(union_usernames)))



