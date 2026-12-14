import json
import urllib.parse
import uuid

import boto3
from botocore.exceptions import ClientError

from backend.app.config import get_settings
from backend.core.logger import logger


class S3Service:
    def __init__(self):
        settings = get_settings().s3
        self.s3_client = boto3.client(
            "s3",
            endpoint_url=settings.endpoint_url,
            aws_access_key_id=settings.access_key,
            aws_secret_access_key=settings.secret_key,
            region_name="us-east-1",
        )
        self.bucket_name = settings.bucket
        self.public_url = settings.public_url.rstrip("/")
        self._bucket_verified = False
        self._ensure_bucket_exists()

    def _ensure_bucket_exists(self) -> None:
        if self._bucket_verified:
            return
        try:
            self.s3_client.head_bucket(Bucket=self.bucket_name)
            self._bucket_verified = True
        except ClientError:
            try:
                self.s3_client.create_bucket(Bucket=self.bucket_name)
                policy = {
                    "Version": "2012-10-17",
                    "Statement": [
                        {
                            "Sid": "PublicReadGetObject",
                            "Effect": "Allow",
                            "Principal": "*",
                            "Action": ["s3:GetObject"],
                            "Resource": [f"arn:aws:s3:::{self.bucket_name}/*"],
                        }
                    ],
                }
                self.s3_client.put_bucket_policy(
                    Bucket=self.bucket_name,
                    Policy=json.dumps(policy),
                )
                self._bucket_verified = True
            except Exception as exc:
                logger.warning(f"Не удалось создать S3 bucket '{self.bucket_name}': {exc}")
        except Exception as exc:
            logger.warning(f"S3 временно недоступен при инициализации: {exc}")

    def upload_file(
        self,
        file_bytes: bytes,
        filename: str,
        content_type: str,
        prefix: str = "media",
    ) -> str:
        self._ensure_bucket_exists()
        clean_name = (filename or "file.bin").replace("\\", "/").split("/")[-1]
        clean_prefix = prefix.strip("/")
        key = f"{clean_prefix}/{uuid.uuid4().hex}_{clean_name}" if clean_prefix else f"{uuid.uuid4().hex}_{clean_name}"

        self.s3_client.put_object(
            Bucket=self.bucket_name,
            Key=key,
            Body=file_bytes,
            ContentType=content_type or "application/octet-stream",
        )
        safe_key = urllib.parse.quote(key, safe="/")
        return f"{self.public_url}/{self.bucket_name}/{safe_key}"

    def delete_by_url(self, url: str) -> None:
        if not url:
            return
        marker = f"/{self.bucket_name}/"
        if marker not in url:
            return
        raw_key = url.split(marker, 1)[1].split("?", 1)[0]
        key = urllib.parse.unquote(raw_key)
        if not key:
            return
        try:
            self.s3_client.delete_object(Bucket=self.bucket_name, Key=key)
        except Exception as exc:
            logger.warning(f"Не удалось удалить файл из S3 ({key}): {exc}")
