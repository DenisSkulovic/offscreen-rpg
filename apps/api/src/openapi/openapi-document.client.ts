import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';

export class OpenApiDocumentClient {
  describe(app: INestApplication): OpenAPIObject {
    return SwaggerModule.createDocument(app, new DocumentBuilder().build());
  }

  serve(app: INestApplication): void {
    this.describe(app);
  }
}
