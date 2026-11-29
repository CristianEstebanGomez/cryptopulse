import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InMemoryCache } from '@apollo/client';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { BacktestPageComponent } from './backtest.page';

describe('BacktestPageComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [BacktestPageComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApollo(() => ({
          link: inject(HttpLink).create({ uri: '/graphql' }),
          cache: new InMemoryCache(),
        })),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('rejects fastWindow >= slowWindow before sending requests', () => {
    const fixture = TestBed.createComponent(BacktestPageComponent);
    const comp = fixture.componentInstance;
    comp.form.patchValue({ fastWindow: 40, slowWindow: 20 });

    expect(comp.windowError()).toBe('Fast Window must be smaller than Slow Window.');
  });
});
